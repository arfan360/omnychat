import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";
import { listLogisticsIntegrations } from "@/lib/courier/workspace-integrations";

/**
 * Customer Courier / Order Fraud Risk Checker.
 * Reuses workspace risk-rules thresholds, checks DB-saved courier credentials
 * honestly, and flags duplicate/recent burst orders on the same phone number.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const phone = (new URL(req.url).searchParams.get("phone") || "").trim();
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) {
    return NextResponse.json({ error: "সঠিক ফোন নম্বর দিন (যেমন 017XXXXXXXX)" }, { status: 400 });
  }

  const [rows, recentBurst, riskDecision, logistics] = await Promise.all([
    db
      .select({
        status: orders.status,
        totalAmount: orders.totalAmount,
        createdAt: orders.createdAt,
        orderNumber: orders.orderNumber,
      })
      .from(orders)
      .where(and(eq(orders.workspaceId, workspaceId), eq(orders.customerPhone, phone)))
      .orderBy(desc(orders.createdAt))
      .limit(20),
    db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.workspaceId, workspaceId),
          eq(orders.customerPhone, phone),
          gte(orders.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))
        )
      ),
    evaluateOrderRisk(workspaceId, phone),
    listLogisticsIntegrations(workspaceId).catch(() => []),
  ]);

  const total = riskDecision.totalOrders;
  const delivered = riskDecision.delivered;
  const cancelled = riskDecision.cancelled;
  const returned = riskDecision.returned;
  const successRate = total > 0 ? Math.round((delivered / total) * 100) : 0;
  const duplicate24h = recentBurst.length >= 2;

  const connectedCouriers = logistics
    .filter((l) => l.status === "connected" && (l.type === "courier_steadfast" || l.type === "courier_pathao"))
    .map((l) => l.type);
  if (process.env.STEADFAST_API_KEY && !connectedCouriers.includes("courier_steadfast")) {
    connectedCouriers.push("courier_steadfast");
  }
  if (process.env.PATHAO_CLIENT_ID && !connectedCouriers.includes("courier_pathao")) {
    connectedCouriers.push("courier_pathao");
  }

  const riskScore = Math.min(100, riskDecision.riskScore + (duplicate24h ? 15 : 0));

  const labelBn =
    riskDecision.riskLevel === "high"
      ? "উচ্চ ঝুঁকি — অগ্রিম ডেলিভারি চার্জ নিন"
      : riskDecision.riskLevel === "medium"
      ? "মাঝারি ঝুঁকি — কল করে কনফার্ম করুন"
      : total === 0
      ? "নতুন কাস্টমার (পূর্ববর্তী অর্ডার নেই)"
      : "নিরাপদ কাস্টমার";

  return NextResponse.json({
    phone,
    totalOrders: total,
    delivered,
    cancelled,
    returned,
    successRate,
    duplicate24h,
    recent24hCount: recentBurst.length,
    riskScore,
    riskLevel: riskDecision.riskLevel,
    labelBn,
    decision: riskDecision.decision,
    requireAdvancePayment: riskDecision.decision === "partial_cod",
    advanceRequiredBdt: riskDecision.advanceRequiredBdt,
    customerMessageBn: riskDecision.customerMessageBn,
    source: "internal_order_history",
    externalFraudApiConnected: false,
    courierApiConnected: connectedCouriers.length > 0,
    connectedCouriers,
    recentOrders: rows.slice(0, 10),
  });
}
