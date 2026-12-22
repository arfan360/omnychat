import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { orders } from "@/db/schema.ecommerce";
import {
  applyApprovedPriceChange,
  generateDynamicPricingProposals,
} from "@/lib/ai/dynamic-pricing";
import {
  executeApprovedFulfillment,
  queueFulfillmentApproval,
} from "@/lib/fulfillment/auto-3pl";
import { analyzeVoiceTone } from "@/lib/voice/tone-analyzer";

const PostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("propose_pricing"),
    saveAsPending: z.boolean().optional().default(true),
  }),
  z.object({
    action: z.literal("propose_fulfillment"),
    orderId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("analyze_tone"),
    text: z.string().trim().min(1).max(1500),
    rmsEnergy: z.coerce.number().min(0).max(0.5).optional(),
    wordsPerMinute: z.coerce.number().min(20).max(350).optional(),
  }),
]);

const DecisionSchema = z.object({
  actionId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const [pending, readyOrders] = await Promise.all([
    db
      .select()
      .from(pendingAiActions)
      .where(
        and(
          eq(pendingAiActions.workspaceId, wsId),
          inArray(pendingAiActions.toolName, ["dynamic_price_change", "auto_fulfillment_dispatch"])
        )
      )
      .orderBy(desc(pendingAiActions.createdAt))
      .limit(50),
    db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        deliveryCity: orders.deliveryCity,
        totalAmount: orders.totalAmount,
        status: orders.status,
      })
      .from(orders)
      .where(
        and(
          eq(orders.workspaceId, wsId),
          inArray(orders.status, ["pending", "approved", "processing"])
        )
      )
      .orderBy(desc(orders.createdAt))
      .limit(30),
  ]);

  return NextResponse.json({ ok: true, actions: pending, readyOrders });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const d = parsed.data;
  if (d.action === "analyze_tone") {
    const profile = analyzeVoiceTone(d.text, {
      rmsEnergy: d.rmsEnergy,
      wordsPerMinute: d.wordsPerMinute,
    });
    return NextResponse.json({ ok: true, profile });
  }

  if (d.action === "propose_pricing") {
    await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);
    const res = await generateDynamicPricingProposals(wsId, d.saveAsPending);
    return NextResponse.json({ ok: true, ...res });
  }

  // propose_fulfillment
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  const res = await queueFulfillmentApproval(wsId, d.orderId);
  return NextResponse.json(res, { status: res.ok ? 201 : 400 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = DecisionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });

  const { actionId, decision } = parsed.data;
  const [row] = await db
    .select({ id: pendingAiActions.id, toolName: pendingAiActions.toolName, status: pendingAiActions.status })
    .from(pendingAiActions)
    .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, wsId)))
    .limit(1);

  if (!row) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
  if (row.status !== "pending") return NextResponse.json({ error: `Already ${row.status}` }, { status: 409 });

  if (decision === "reject") {
    await db
      .update(pendingAiActions)
      .set({ status: "rejected", decidedBy: session.userId, decidedAt: new Date() })
      .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, wsId)));
    return NextResponse.json({ ok: true, decision: "rejected" });
  }

  if (row.toolName === "dynamic_price_change") {
    const res = await applyApprovedPriceChange(wsId, actionId, session.userId);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (row.toolName === "auto_fulfillment_dispatch") {
    const res = await executeApprovedFulfillment(wsId, actionId, session.userId);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  return NextResponse.json({ error: "Unsupported tool type" }, { status: 400 });
}
