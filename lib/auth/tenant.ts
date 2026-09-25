import { workspaceMembers, workspaces } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { withSystemContext, withTenantContext } from "@/lib/db/rls-context";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";

export class TenantAccessError extends Error {
  constructor(message = "Not authorized for this workspace") {
    super(message);
    this.name = "TenantAccessError";
  }
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  role: string;
}

async function withDbRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 350): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

/**
 * Retrieves all workspaces the user is a member of with automatic retry for serverless network resilience.
 */
export async function getUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  try {
    // Membership resolution must happen before a tenant context exists.
    // It is still scoped to the authenticated user, never to client input.
    return await withDbRetry(() => withSystemContext(async (tx) => {
      const [user] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (isSuperAdminEmail(user?.email)) {
        const allWorkspaces = await tx
          .select({
            id: workspaces.id,
            name: workspaces.name,
            slug: workspaces.slug,
            status: workspaces.status,
            role: workspaceMembers.role,
          })
          .from(workspaces)
          .leftJoin(workspaceMembers, and(
            eq(workspaceMembers.workspaceId, workspaces.id),
            eq(workspaceMembers.role, "owner")
          ));
        return allWorkspaces.map((workspace) => ({
          ...workspace,
          role: workspace.role ?? "owner",
        }));
      }

      return await tx
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          status: workspaces.status,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(eq(workspaceMembers.userId, userId));
      }));
  } catch (err) {
    console.error("Database query failed in getUserWorkspaces:", err);
    return [];
  }
}

/**
 * Returns the currently active workspace for the user.
 * Prioritizes the `omnichat_active_workspace` cookie, falling back to the first available workspace.
 */
export async function getActiveWorkspaceContext(userId: string): Promise<{
  activeWorkspace: WorkspaceSummary;
  allWorkspaces: WorkspaceSummary[];
} | null> {
  const allWorkspaces = await getUserWorkspaces(userId);
  if (allWorkspaces.length === 0) return null;

  const cookieStore = await cookies();
  const activeId = cookieStore.get("omnichat_active_workspace")?.value;

  const activeWorkspace = allWorkspaces.find((w) => w.id === activeId) ?? allWorkspaces[0];
  return { activeWorkspace, allWorkspaces };
}

type Role = "owner" | "admin" | "agent" | "viewer";

/**
 * CRITICAL CHOKE POINT — every server action / API route that touches
 * workspace-scoped data must call this first and use ONLY the userId it
 * came in with (from the authenticated session, never from a client
 * body/param) as the identity being checked.
 *
 * Unlike the earlier Supabase/RLS build, Neon+Drizzle has no
 * database-enforced fallback if a query forgets this check — this
 * function IS the tenant isolation boundary. See db/schema.core.ts
 * header comment for the full tradeoff explanation.
 */
export async function requireWorkspaceRole(
  authenticatedUserId: string,
  workspaceId: string,
  allowedRoles: Role[] = ["owner", "admin", "agent", "viewer"]
): Promise<{ userId: string; role: Role }> {
  if (!authenticatedUserId) {
    throw new TenantAccessError("Not authenticated");
  }

  const [membership] = await withTenantContext(workspaceId, (tx) => tx
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, authenticatedUserId)
      )
    )
    .limit(1));

  if (!membership) {
    throw new TenantAccessError(
      `User ${authenticatedUserId} is not a member of workspace ${workspaceId}`
    );
  }

  if (!allowedRoles.includes(membership.role as Role)) {
    throw new TenantAccessError(
      `Role '${membership.role}' is not permitted to perform this action`
    );
  }

  return { userId: authenticatedUserId, role: membership.role as Role };
}

/**
 * Resolves tenant identity from a VERIFIED webhook payload (e.g. a
 * Facebook Page ID), never from a client-supplied header. This is how
 * server-to-server flows get a workspaceId without trusting an
 * unauthenticated caller's claim — the signature check (see
 * lib/facebook/webhook-verify.ts) must already have passed before this
 * is called.
 */
export async function resolveWorkspaceByExternalChannelId(
  channelType: string,
  externalAccountId: string
) {
  const { db } = await import("@/db");
  const { channels } = await import("@/db/schema.channels");
  const { and, eq } = await import("drizzle-orm");

  const [row] = await db
    .select({
      id: channels.id,
      workspaceId: channels.workspaceId,
      aiReplyEnabled: channels.aiReplyEnabled,
      status: channels.status,
    })
    .from(channels)
    .where(and(eq(channels.channelType, channelType), eq(channels.externalAccountId, externalAccountId)))
    .limit(1);

  if (!row) {
    throw new TenantAccessError(
      `No workspace is connected to ${channelType} account ${externalAccountId}`
    );
  }
  return row;
}
