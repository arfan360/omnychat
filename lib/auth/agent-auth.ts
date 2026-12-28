import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { verifyDesktopHelperToken } from "@/lib/agent-studio/desktop-token";

export interface AgentCallerIdentity {
  workspaceId: string;
  userId: string | null;
  source: "session" | "desktop_token";
}

/**
 * Resolves tenant identity from EITHER:
 *   1. `X-Desktop-Token` (HMAC-signed token paired to one workspace), OR
 *   2. Unified Auth (`Authorization: Bearer <accessToken>` or `HttpOnly` cookie).
 *
 * Workspace ID NEVER comes from request body or query params.
 */
export async function resolveAgentCaller(
  request: Request,
  allowedRoles: Array<"owner" | "admin" | "agent" | "viewer"> = ["owner", "admin", "agent"]
): Promise<AgentCallerIdentity | null> {
  const desktopToken = request.headers.get("x-desktop-token");
  if (desktopToken) {
    const workspaceId = verifyDesktopHelperToken(desktopToken);
    if (!workspaceId) return null;
    return { workspaceId, userId: null, source: "desktop_token" };
  }

  const session = await getSession(request);
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, allowedRoles);
  return {
    workspaceId: context.activeWorkspace.id,
    userId: session.userId,
    source: "session",
  };
}
