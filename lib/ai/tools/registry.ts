import { db } from "@/db";
import { connectedApps, connectedAppPermissions } from "@/db/schema.connected-apps";
import { toolCallAudit, pendingAiActions } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";

export interface ToolContext {
  workspaceId: string;
  conversationId?: string;
}

interface ToolCallRecord {
  connectedAppId: string | null;
  toolName: string;
  requestedScope: string;
  permissionCheckPassed: boolean;
  tenantCheckPassed: boolean;
  succeeded: boolean;
  httpStatus?: number;
  errorMessage?: string;
  requestSummary?: Record<string, unknown>;
}

/**
 * Mandatory choke point for every AI tool call — the "AI -> Tool ->
 * Permission Check -> Tenant Check -> Connected App API -> Result"
 * architecture from the spec, now against Neon/Drizzle instead of
 * Supabase. Same contract as before:
 *   1. Tenant check: connected app must belong to ctx.workspaceId.
 *   2. Permission check: required scope must be granted.
 *   3. Approval gate: if the scope requires approval, queue instead of run.
 *   4. Execute + audit log regardless of outcome.
 *
 * No tool implementation may call an external API directly — everything
 * goes through this function.
 */
export async function executeTool<TResult>(
  ctx: ToolContext,
  opts: {
    connectedAppId: string;
    toolName: string;
    requiredScope: string;
    actionSummary: string;
    payload?: Record<string, unknown>;
    run: () => Promise<TResult>;
  }
): Promise<
  | { status: "success"; result: TResult }
  | { status: "needs_approval"; pendingActionId: string }
  | { status: "denied"; reason: string }
> {
  // 1. Tenant check
  const [app] = await db
    .select({ id: connectedApps.id, status: connectedApps.status })
    .from(connectedApps)
    .where(and(eq(connectedApps.id, opts.connectedAppId), eq(connectedApps.workspaceId, ctx.workspaceId)))
    .limit(1);

  if (!app) {
    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: false,
      tenantCheckPassed: false,
      succeeded: false,
      errorMessage: "Connected app does not belong to this workspace",
    });
    return { status: "denied", reason: "Connected app not found for this workspace" };
  }

  if (app.status !== "connected") {
    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: false,
      tenantCheckPassed: true,
      succeeded: false,
      errorMessage: `Connected app status is '${app.status}', not 'connected'`,
    });
    return { status: "denied", reason: "Connected app is not currently connected" };
  }

  // 2. Permission check
  const [permission] = await db
    .select({ granted: connectedAppPermissions.granted, requiresApproval: connectedAppPermissions.requiresApproval })
    .from(connectedAppPermissions)
    .where(
      and(
        eq(connectedAppPermissions.connectedAppId, opts.connectedAppId),
        eq(connectedAppPermissions.scope, opts.requiredScope)
      )
    )
    .limit(1);

  if (!permission?.granted) {
    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: false,
      tenantCheckPassed: true,
      succeeded: false,
      errorMessage: `Scope '${opts.requiredScope}' is not granted`,
    });
    return { status: "denied", reason: `Missing permission: ${opts.requiredScope}` };
  }

  // 3. Approval gate
  if (permission.requiresApproval) {
    const [pending] = await db
      .insert(pendingAiActions)
      .values({
        workspaceId: ctx.workspaceId,
        conversationId: ctx.conversationId ?? null,
        connectedAppId: opts.connectedAppId,
        toolName: opts.toolName,
        requestedScope: opts.requiredScope,
        actionSummary: opts.actionSummary,
        payload: opts.payload ?? {},
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .returning({ id: pendingAiActions.id });

    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: true,
      tenantCheckPassed: true,
      succeeded: false,
      errorMessage: "Awaiting human approval",
    });

    if (!pending) return { status: "denied", reason: "Failed to queue action for approval" };
    return { status: "needs_approval", pendingActionId: pending.id };
  }

  // 4. Execute — never swallow a failure into a fabricated success.
  try {
    const result = await opts.run();
    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: true,
      tenantCheckPassed: true,
      succeeded: true,
      requestSummary: redact(opts.payload),
    });
    return { status: "success", result };
  } catch (err) {
    await logToolCall(ctx, {
      connectedAppId: opts.connectedAppId,
      toolName: opts.toolName,
      requestedScope: opts.requiredScope,
      permissionCheckPassed: true,
      tenantCheckPassed: true,
      succeeded: false,
      errorMessage: err instanceof Error ? err.message : String(err),
      requestSummary: redact(opts.payload),
    });
    throw err;
  }
}

async function logToolCall(ctx: ToolContext, record: ToolCallRecord) {
  await db.insert(toolCallAudit).values({
    workspaceId: ctx.workspaceId,
    conversationId: ctx.conversationId ?? null,
    connectedAppId: record.connectedAppId,
    toolName: record.toolName,
    requestedScope: record.requestedScope,
    permissionCheckPassed: record.permissionCheckPassed,
    tenantCheckPassed: record.tenantCheckPassed,
    succeeded: record.succeeded,
    httpStatus: record.httpStatus ?? null,
    errorMessage: record.errorMessage ?? null,
    requestSummary: record.requestSummary ?? {},
  });
}

function redact(payload?: Record<string, unknown>): Record<string, unknown> {
  if (!payload) return {};
  const clone = { ...payload };
  for (const key of Object.keys(clone)) {
    if (/token|key|secret|password|credential/i.test(key)) clone[key] = "[redacted]";
  }
  return clone;
}
