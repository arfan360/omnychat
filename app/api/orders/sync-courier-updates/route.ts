import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { messages } from "@/db/schema.channels";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { getSteadfastDeliveryStatus } from "@/lib/courier/steadfast";
import { getPathaoOrderStatus, type PathaoCredentials } from "@/lib/courier/pathao";
import { getLogisticsCredentials } from "@/lib/courier/workspace-integrations";
import { getRiskRuleConfig } from "@/lib/ecommerce/risk-rules";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";
import { sendCleanPurchaseToMetaCapi } from "@/lib/meta/capi";
import { restockOrderItems } from "@/lib/ecommerce/orders";

export const runtime = "nodejs";

/**
 * Polls active Steadfast parcels for the workspace, updates changed statuses,
 * sends automatic `in_transit` tracking updates, and queues or sends review
 * requests on delivery (respecting `autoReviewRequireApproval`).
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const cronSecret = process.env.CRON_SECRET;
  const isCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  let targetWorkspaceId: string | null = null;
  if (!isCron) {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const context = await getActiveWorkspaceContext(session.userId);
    if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
    targetWorkspaceId = context.activeWorkspace.id;
  } else {
    targetWorkspaceId = req.nextUrl.searchParams.get("workspaceId");
  }

  if (!targetWorkspaceId) {
    return NextResponse.json({ error: "workspaceId required for cron sync" }, { status: 400 });
  }

  const [steadfastCreds, pathaoCreds] = await Promise.all([
    getLogisticsCredentials<{ apiKey?: string; secretKey?: string }>(targetWorkspaceId, "courier_steadfast"),
    getLogisticsCredentials<PathaoCredentials>(targetWorkspaceId, "courier_pathao"),
  ]);

  const hasSteadfast = Boolean(steadfastCreds?.apiKey && steadfastCreds?.secretKey && !steadfastCreds.apiKey.includes("placeholder"));
  const hasPathao = Boolean(pathaoCreds?.clientId && pathaoCreds?.clientSecret && pathaoCreds?.username && pathaoCreds?.password);

  if (!hasSteadfast && !hasPathao) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      message: "Steadfast/Pathao API যুক্ত না থাকায় লাইভ সিঙ্ক স্কিপ করা হয়েছে।",
      checked: 0,
      updated: 0,
      notified: 0,
      reviewsQueued: 0,
    });
  }

  const cfg = await getRiskRuleConfig(targetWorkspaceId);
  const activeOrders = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.workspaceId, targetWorkspaceId),
        inArray(orders.status, ["approved", "processing", "ready_to_ship", "in_transit"]),
        isNotNull(orders.courierTrackingCode)
      )
    )
    .limit(30);

  let updated = 0;
  let notified = 0;
  let reviewsQueued = 0;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");

  for (const ord of activeOrders) {
    if (!ord.courierTrackingCode) continue;
    try {
      let rawStatus = "";
      let courierStatusLabel = "";
      if (ord.courierName === "pathao" && hasPathao && pathaoCreds) {
        const pStatus = await getPathaoOrderStatus(pathaoCreds, ord.courierTrackingCode);
        rawStatus = String(pStatus.status || "").toLowerCase();
        courierStatusLabel = pStatus.status || rawStatus;
      } else if (hasSteadfast && steadfastCreds?.apiKey && steadfastCreds?.secretKey) {
        const live = await getSteadfastDeliveryStatus(
          { apiKey: steadfastCreds.apiKey, secretKey: steadfastCreds.secretKey },
          ord.courierTrackingCode
        );
        rawStatus = String(live?.delivery_status || "").toLowerCase();
        courierStatusLabel = live?.delivery_status || rawStatus;
      }
      if (!rawStatus || rawStatus === "unknown") continue;

      let nextStatus = ord.status;
      if (rawStatus.includes("delivered") && !rawStatus.includes("partial")) {
        nextStatus = "delivered";
      } else if (rawStatus.includes("cancel") || rawStatus.includes("return")) {
        nextStatus = rawStatus.includes("return") ? "returned" : "cancelled";
      } else if (rawStatus.includes("transit") || rawStatus.includes("pickup") || rawStatus.includes("dispatched")) {
        nextStatus = "in_transit";
      }

      if (nextStatus === ord.status && courierStatusLabel === ord.courierStatus) continue;

      await db
        .update(orders)
        .set({
          status: nextStatus,
          courierStatus: courierStatusLabel,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, ord.id), eq(orders.workspaceId, targetWorkspaceId)));
      updated++;

      if (
        (nextStatus === "cancelled" || nextStatus === "returned") &&
        ord.status !== "cancelled" &&
        ord.status !== "returned"
      ) {
        await restockOrderItems(targetWorkspaceId, ord.id).catch(() => {});
      }

      if (nextStatus === "in_transit" && ord.status !== "in_transit" && ord.conversationId && cfg.autoCourierNotifyInTransit) {
        const trackLink = appUrl
          ? `${appUrl}/orders/track/${ord.orderNumber}?ws=${targetWorkspaceId}`
          : `/orders/track/${ord.orderNumber}?ws=${targetWorkspaceId}`;
        const transitText = `🚚 সুখবর ${ord.customerName}! আপনার অর্ডার #${ord.orderNumber} কুরিয়ারে পাঠানো হয়েছে।\nলাইভ ট্র্যাকিং: ${trackLink}`;
        const sent = await sendOutboundConversationMessage(targetWorkspaceId, ord.conversationId, transitText).catch(() => ({
          ok: false as const,
        }));
        await db.insert(messages).values({
          workspaceId: targetWorkspaceId,
          conversationId: ord.conversationId,
          senderType: "system",
          content: transitText,
          deliveryStatus: sent.ok ? "delivered" : "failed",
        }).catch(() => {});
        if (sent.ok) notified++;
      }

      if (nextStatus === "delivered" && ord.status !== "delivered") {
        await sendCleanPurchaseToMetaCapi(targetWorkspaceId, {
          id: ord.id,
          orderNumber: ord.orderNumber,
          customerPhone: ord.customerPhone,
          deliveryCity: ord.deliveryCity,
          totalAmount: ord.totalAmount,
          currency: "BDT",
        }).catch(() => {});

        if (ord.conversationId && cfg.autoReviewOnDelivery) {
          const reviewText = `ধন্যবাদ ${ord.customerName}! আপনার অর্ডার #${ord.orderNumber} সফলভাবে ডেলিভারি হয়েছে। পণ্যটি কেমন লেগেছে? অনুগ্রহ করে একটি ছোট রিভিউ বা মতামত জানিয়ে দিন। 😊`;
          if (cfg.autoReviewRequireApproval) {
            await db.insert(pendingAiActions).values({
              workspaceId: targetWorkspaceId,
              conversationId: ord.conversationId,
              toolName: "send_review_request",
              requestedScope: "messages.send",
              actionSummary: `রিভিউ অনুরোধ পাঠান: #${ord.orderNumber} (${ord.customerName})`,
              payload: {
                orderId: ord.id,
                orderNumber: ord.orderNumber,
                conversationId: ord.conversationId,
                messageText: reviewText,
              },
              status: "pending",
              expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
            });
            reviewsQueued++;
          } else {
            const sent = await sendOutboundConversationMessage(targetWorkspaceId, ord.conversationId, reviewText).catch(() => ({
              ok: false as const,
            }));
            await db.insert(messages).values({
              workspaceId: targetWorkspaceId,
              conversationId: ord.conversationId,
              senderType: "system",
              content: reviewText,
              deliveryStatus: sent.ok ? "delivered" : "failed",
            }).catch(() => {});
            if (sent.ok) notified++;
          }
        }
      }
    } catch {
      // Skip failing individual parcel lookups cleanly
    }
  }

  return NextResponse.json({
    ok: true,
    checked: activeOrders.length,
    updated,
    notified,
    reviewsQueued,
  });
}
