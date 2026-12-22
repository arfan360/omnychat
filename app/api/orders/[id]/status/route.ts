import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { messages } from "@/db/schema.channels";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";
import { sendCleanPurchaseToMetaCapi } from "@/lib/meta/capi";
import { getRiskRuleConfig } from "@/lib/ecommerce/risk-rules";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";
import { restockOrderItems } from "@/lib/ecommerce/orders";

const OrderIdSchema = z.string().uuid();
const UpdateStatusSchema = z.object({
  status: z
    .enum([
      "pending",
      "on_hold",
      "approved",
      "processing",
      "ready_to_ship",
      "in_transit",
      "delivered",
      "flagged",
      "returned",
      "cancelled",
    ])
    .optional(),
  courierStatus: z.string().trim().max(120).optional(),
  cancelReason: z.string().trim().max(400).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
  paymentStatus: z.enum(["unpaid", "pending", "due", "partial", "paid", "collected", "refunded"]).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  const { id } = await params;
  if (!OrderIdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
  }

  const rawBody = await req.json().catch(() => ({}));
  const parsed = UpdateStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid status update payload" }, { status: 400 });
  }
  const body = parsed.data;

  const [before] = await db
    .select({
      id: orders.id,
      status: orders.status,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      deliveryCity: orders.deliveryCity,
      totalAmount: orders.totalAmount,
      conversationId: orders.conversationId,
    })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, wsId)))
    .limit(1);

  if (!before) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const updateData: Record<string, unknown> = { updatedAt: new Date() };
  if (body.status !== undefined) updateData.status = body.status;
  if (body.courierStatus !== undefined) updateData.courierStatus = body.courierStatus || null;
  if (body.cancelReason !== undefined) updateData.cancelReason = body.cancelReason || null;
  if (body.internalNotes !== undefined) updateData.internalNotes = body.internalNotes || null;
  if (body.paymentStatus !== undefined) updateData.paymentStatus = body.paymentStatus;

  await db
    .update(orders)
    .set(updateData)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, wsId)));

  // Restore inventory stock once when transitioning into cancelled/returned
  if (
    (body.status === "cancelled" || body.status === "returned") &&
    before.status !== "cancelled" &&
    before.status !== "returned"
  ) {
    await restockOrderItems(wsId, id).catch(() => {});
  }

  // Trigger auto tracking update on transition to `in_transit`
  let trackingNotified = false;
  if (body.status === "in_transit" && before.status !== "in_transit" && before.conversationId) {
    const cfg = await getRiskRuleConfig(wsId).catch(() => null);
    if (cfg?.autoCourierNotifyInTransit !== false) {
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
      const trackLink = appUrl
        ? `${appUrl}/orders/track/${before.orderNumber}?ws=${wsId}`
        : `/orders/track/${before.orderNumber}?ws=${wsId}`;
      const transitText = `🚚 সুখবর ${before.customerName}! আপনার অর্ডার #${before.orderNumber} কুরিয়ারে পাঠানো হয়েছে।\nলাইভ ট্র্যাকিং: ${trackLink}`;
      const sent = await sendOutboundConversationMessage(wsId, before.conversationId, transitText).catch(() => ({
        ok: false as const,
        channelType: "unknown",
        error: "Dispatch failed",
      }));
      await db
        .insert(messages)
        .values({
          workspaceId: wsId,
          conversationId: before.conversationId,
          senderType: "system",
          content: transitText,
          deliveryStatus: sent.ok ? "delivered" : "failed",
        })
        .catch(() => {});
      trackingNotified = sent.ok;
    }
  }

  // Trigger Clean Meta CAPI Purchase & Auto-Review (Direct or Approval Queue) ONLY on real transition to `delivered`
  let capiResult: { sent: boolean; skippedReason?: string; error?: string } | null = null;
  let reviewQueued = false;
  let reviewApprovalPending = false;

  if (body.status === "delivered" && before.status !== "delivered") {
    capiResult = await sendCleanPurchaseToMetaCapi(wsId, {
      id: before.id,
      orderNumber: before.orderNumber,
      customerPhone: before.customerPhone,
      deliveryCity: before.deliveryCity,
      totalAmount: before.totalAmount,
      currency: "BDT",
    }).catch((err) => ({ sent: false, error: err instanceof Error ? err.message : String(err) }));

    const cfg = await getRiskRuleConfig(wsId).catch(() => null);
    if (cfg?.autoReviewOnDelivery && before.conversationId) {
      const reviewText = `ধন্যবাদ ${before.customerName}! আপনার অর্ডার #${before.orderNumber} সফলভাবে ডেলিভারি হয়েছে। পণ্যটি কেমন লেগেছে? অনুগ্রহ করে একটি ছোট রিভিউ বা মতামত জানিয়ে দিন। 😊`;
      if (cfg.autoReviewRequireApproval) {
        await db.insert(pendingAiActions).values({
          workspaceId: wsId,
          conversationId: before.conversationId,
          toolName: "send_review_request",
          requestedScope: "messages.send",
          actionSummary: `রিভিউ অনুরোধ পাঠান: #${before.orderNumber} (${before.customerName})`,
          payload: {
            orderId: before.id,
            orderNumber: before.orderNumber,
            conversationId: before.conversationId,
            messageText: reviewText,
          },
          status: "pending",
          expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
        });
        reviewApprovalPending = true;
      } else {
        const sent = await sendOutboundConversationMessage(wsId, before.conversationId, reviewText).catch(() => ({
          ok: false as const,
          channelType: "unknown",
          error: "Dispatch failed",
        }));
        await db
          .insert(messages)
          .values({
            workspaceId: wsId,
            conversationId: before.conversationId,
            senderType: "system",
            content: reviewText,
            deliveryStatus: sent.ok ? "delivered" : "failed",
          })
          .catch(() => {});
        reviewQueued = sent.ok;
      }
    }
  }

  return NextResponse.json({
    success: true,
    capi: capiResult,
    trackingNotified,
    reviewQueued,
    reviewApprovalPending,
  });
}
