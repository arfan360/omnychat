import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  getCatalogCacheStats,
  invalidateWorkspaceCatalogCache,
  pruneOldNonEssentialMessages,
} from "@/lib/ai/memory-cache";
import { describeWorkspaceRouting } from "@/lib/ai/provider";

export const runtime = "nodejs";

const CleanupSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("prune"),
    retentionDays: z.number().int().min(1).max(90).default(4),
    dryRun: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("clear_cache"),
  }),
]);

/**
 * GET /api/ai/memory-cleanup?days=4
 * Previews how many old non-essential chat messages can be safely pruned
 * (orders, transactions, TrxID, phone numbers, and compact customer memory stay protected).
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const daysParam = Number(new URL(req.url).searchParams.get("days") || "4");
  const retentionDays = Number.isFinite(daysParam) ? Math.max(1, Math.min(90, daysParam)) : 4;

  const [preview, routing] = await Promise.all([
    pruneOldNonEssentialMessages(context.activeWorkspace.id, retentionDays, true),
    describeWorkspaceRouting(context.activeWorkspace.id),
  ]);
  const cacheStats = getCatalogCacheStats(context.activeWorkspace.id);

  return NextResponse.json({ ok: true, preview, routing, cacheStats });
}

/**
 * POST /api/ai/memory-cleanup
 * Executes safe 3–5 day chat cache pruning or immediately clears the workspace's
 * in-memory product catalog cache so newly edited prices load right away.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন মেমোরি ক্লিনআপ চালাতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = CleanupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const wsId = context.activeWorkspace.id;
  if (parsed.data.action === "clear_cache") {
    invalidateWorkspaceCatalogCache(wsId);
    return NextResponse.json({ ok: true, cleared: true });
  }

  const result = await pruneOldNonEssentialMessages(
    wsId,
    parsed.data.retentionDays,
    parsed.data.dryRun
  );

  return NextResponse.json({ ok: true, result });
}
