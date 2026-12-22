import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { messages } from "@/db/schema.channels";
import { and, eq } from "drizzle-orm";
import { createSteadfastOrder } from "@/lib/courier/steadfast";
import { createPathaoOrder, type PathaoCredentials } from "@/lib/courier/pathao";
import { getLogisticsCredentials } from "@/lib/courier/workspace-integrations";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { courier?: "steadfast" | "pathao" };

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)))
    .limit(1);

  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.status === "cancelled" || order.status === "delivered" || order.status === "returned") {
    return NextResponse.json({ error: `Cannot book courier for a ${order.status} order.` }, { status: 409 });
  }
  if (order.courierTrackingCode) {
    return NextResponse.json(
      { error: `Already booked with ${order.courierName || "courier"} (${order.courierTrackingCode}).` },
      { status: 409 }
    );
  }

  try {
    const [steadfastCreds, pathaoCreds] = await Promise.all([
      getLogisticsCredentials<{ apiKey?: string; secretKey?: string }>(workspaceId, "courier_steadfast"),
      getLogisticsCredentials<PathaoCredentials>(workspaceId, "courier_pathao"),
    ]);

    const preferred: "steadfast" | "pathao" =
      body.courier === "pathao"
        ? "pathao"
        : body.courier === "steadfast"
        ? "steadfast"
        : pathaoCreds?.clientId && !steadfastCreds?.apiKey
        ? "pathao"
        : "steadfast";

    let courierName = preferred;
    let trackingCode = "";
    let consignmentId = "";
    let isDemoMode = false;

    if (preferred === "pathao") {
      if (!pathaoCreds?.clientId || !pathaoCreds.clientSecret || !pathaoCreds.username || !pathaoCreds.password || !pathaoCreds.storeId) {
        return NextResponse.json(
          {
            error: "pathao_not_configured",
            message: "Pathao Courier API তথ্য যুক্ত করা হয়নি। Orders পেজের 'কুরিয়ার ও Google API' কার্ডে Pathao কী যোগ করুন।",
          },
          { status: 400 }
        );
      }
      const pRes = await createPathaoOrder(pathaoCreds, {
        merchantOrderId: order.orderNumber,
        recipientName: order.customerName,
        recipientPhone: order.customerPhone,
        recipientAddress: order.deliveryAddress,
        amountToCollect: Number(order.totalAmount),
        specialInstruction: order.customerNotes || "Deliver carefully",
      });
      trackingCode = pRes.consignmentId;
      consignmentId = pRes.consignmentId;
      courierName = "pathao";
    } else {
      const apiKey = steadfastCreds?.apiKey?.trim() || process.env.STEADFAST_API_KEY?.trim() || "";
      const secretKey = steadfastCreds?.secretKey?.trim() || process.env.STEADFAST_SECRET_KEY?.trim() || "";
      isDemoMode = !apiKey || !secretKey;
      const courierResult = await createSteadfastOrder(
        { apiKey, secretKey },
        {
          invoice: order.orderNumber,
          recipient_name: order.customerName,
          recipient_phone: order.customerPhone,
          recipient_address: order.deliveryAddress,
          cod_amount: Number(order.totalAmount),
          note: order.customerNotes || "Deliver carefully",
        }
      );
      trackingCode = courierResult.consignment?.tracking_code || `STF${Date.now().toString().slice(-6)}`;
      consignmentId = String(courierResult.consignment?.consignment_id || `CID${Date.now().toString().slice(-6)}`);
      courierName = "steadfast";
    }

    await db
      .update(orders)
      .set({
        status: "in_transit",
        courierName,
        courierTrackingCode: trackingCode,
        courierConsignmentId: consignmentId,
        courierStatus: "in_transit",
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)));

    // If linked to an inbox conversation, actually dispatch tracking notification to customer channel
    let trackingNotified = false;
    if (order.conversationId) {
      const courierLabel = courierName === "pathao" ? "Pathao" : "Steadfast";
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
      const trackLink = appUrl
        ? `${appUrl}/orders/track/${order.orderNumber}?ws=${workspaceId}`
        : `/orders/track/${order.orderNumber}?ws=${workspaceId}`;
      const trackingMsg = `🚚 সুখবর! আপনার অর্ডারটি #${order.orderNumber} কুরিয়ারে (${courierLabel}) হস্তান্তর করা হয়েছে।\n\n📌 ট্র্যাকিং কোড: ${trackingCode}\n🔗 লাইভ ট্র্যাকিং লিংক: ${trackLink}\n\nডেলিভারি ম্যান দ্রুতই আপনার সাথে যোগাযোগ করবেন 😊`;

      const sent = await sendOutboundConversationMessage(workspaceId, order.conversationId, trackingMsg).catch(() => ({
        ok: false as const,
      }));
      trackingNotified = sent.ok;

      await db.insert(messages).values({
        workspaceId,
        conversationId: order.conversationId,
        senderType: "system",
        content: trackingMsg,
        deliveryStatus: sent.ok ? "delivered" : "failed",
      });
    }

    return NextResponse.json({
      success: true,
      courierName,
      trackingCode,
      consignmentId,
      status: "in_transit",
      demoMode: isDemoMode,
      trackingNotified,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
