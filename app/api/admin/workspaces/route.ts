import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { aiCalls } from "@/db/schema.voice";
import { channels, conversations, messages } from "@/db/schema.channels";
import { count, eq, desc, and } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { z } from "zod";
import { withSystemContext } from "@/lib/db/rls-context";

const CreateStoreSchema = z.object({
  businessName: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(6),
  plan: z.enum(["free", "pro", "enterprise"]).default("free"),
});

const UpdateStatusSchema = z.object({
  workspaceId: z.string().uuid(),
  action: z.enum(["approve", "suspend", "activate"]),
});

/**
 * Super Admin Management API.
 * Strict oversight across all client stores in the system.
 */
export async function GET(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  // Fetch all workspaces with their owners and metrics
  const allStores = await withSystemContext(async (tx) => {
    const stores = await tx
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        status: workspaces.status,
        plan: workspaces.plan,
        businessType: workspaces.businessType,
        createdAt: workspaces.createdAt,
        ownerEmail: users.email,
      })
      .from(workspaces)
      .leftJoin(workspaceMembers, and(eq(workspaces.id, workspaceMembers.workspaceId, ), eq(workspaceMembers.role, "owner")))
      .leftJoin(users, eq(workspaceMembers.userId, users.id))
      .orderBy(desc(workspaces.createdAt));

    return Promise.all(stores.map(async (store) => {
      const [memberCount, channelCount, conversationCount, messageCount, callCount] = await Promise.all([
        tx.select({ value: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, store.id)),
        tx.select({ value: count() }).from(channels).where(eq(channels.workspaceId, store.id)),
        tx.select({ value: count() }).from(conversations).where(eq(conversations.workspaceId, store.id)),
        tx.select({ value: count() }).from(messages).where(eq(messages.workspaceId, store.id)),
        tx.select({ value: count() }).from(aiCalls).where(eq(aiCalls.workspaceId, store.id)),
      ]);
      return {
        ...store,
        metrics: {
          members: memberCount[0]?.value ?? 0,
          channels: channelCount[0]?.value ?? 0,
          conversations: conversationCount[0]?.value ?? 0,
          messages: messageCount[0]?.value ?? 0,
          calls: callCount[0]?.value ?? 0,
        },
      };
    }));
  });

  return NextResponse.json({ stores: allStores });
}

export async function POST(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = CreateStoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { businessName, email, password, plan } = parsed.data;

  const result = await withSystemContext(async (tx) => {
    // 1. Check if user already exists
    let [user] = await tx.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);

    if (!user) {
      const passwordHash = await hashPassword(password);
      const [newUser] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .returning({ id: users.id, email: users.email });
      user = newUser;
    }

    if (!user) throw new Error("Failed to create or resolve user");

  // 2. Create Workspace pre-approved as 'active' by Super Admin
  const slug = `${businessName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "workspace"}-${user.id.slice(0, 6)}`;

    const [workspace] = await tx
    .insert(workspaces)
    .values({
      name: businessName,
      slug,
      status: "active",
      plan,
    })
    .returning({ id: workspaces.id, name: workspaces.name, status: workspaces.status });

    if (!workspace) throw new Error("Failed to create workspace");

  // 3. Assign user as owner
    await tx.insert(workspaceMembers).values({
    workspaceId: workspace.id,
    userId: user.id,
    role: "owner",
  });

    return {
    success: true,
    store: {
      id: workspace.id,
      name: workspace.name,
      email: user.email,
      status: workspace.status,
    },
    };
  });
  return NextResponse.json(result);
}

export async function PATCH(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const { workspaceId, action } = parsed.data;
  const newStatus = action === "suspend" ? "suspended" : "active";

  await withSystemContext((tx) => tx
    .update(workspaces)
    .set({ status: newStatus, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId)));

  return NextResponse.json({ success: true, status: newStatus });
}

export async function DELETE(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get("workspaceId");

  if (!workspaceId) {
    return NextResponse.json({ error: "Missing workspaceId" }, { status: 400 });
  }

  await withSystemContext((tx) => tx.delete(workspaces).where(eq(workspaces.id, workspaceId)));

  return NextResponse.json({ success: true });
}
