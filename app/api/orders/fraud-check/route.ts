import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";

/**
 * Customer Courier / Order Fraud Risk Checker.
 * Calculates delivery success & return ratio from workspace order history.
 * Ready to combine with external Steadfast/Pathao/RedX APIs when keys are configured.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const phone = (new URL(req.url).searchParams.get("phone") || "").trim();
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) {
    return NextResponse.json({ error: "সঠিক ফোন নম্বর দিন (যেমন 017XXXXXXXX)" }, { status: 400 });
  }

  const rows = await db
    .select({
      status: orders.status,
      totalAmount: orders.totalAmount,
      createdAt: orders.createdAt,
      orderNumber: orders.orderNumber,
    })
    .from(orders)
    .where(and(eq(orders.workspaceId, context.activeWorkspace.id), eq(orders.customerPhone, phone)));

  const total = rows.length;
  const delivered = rows.filter((r) => r.status === "delivered").length;
  const cancelled = rows.filter((r) => r.status === "cancelled").length;
  const returned = rows.filter((r) => r.status === "returned").length;
  const bad = cancelled + returned;

  let riskScore = 20; // neutral for first-time buyers
  let riskLevel: "low" | "medium" | "high" | "new" = "new";
  let labelBn = "নতুন কাস্টমার";

  if (total > 0) {
    const successRate = delivered / total;
    const badRate = bad / total;
    riskScore = Math.min(100, Math.max(5, Math.round(badRate * 100 + (1 - successRate) * 20)));
    if (riskScore >= 60) {
      riskLevel = "high";
      labelBn = "উচ্চ ঝুঁকি — অগ্রিম ডেলিভারি চার্জ নিন";
    } else if (riskScore >= 30) {
      riskLevel = "medium";
      labelBn = "মাঝারি ঝুঁকি — কল করে কনফার্ম করুন";
    } else {
      riskLevel = "low";
      labelBn = "নিরাপদ কাস্টমার";
    }
  }

  const riskDecision = await evaluateOrderRisk(context.activeWorkspace.id, phone).catch(() => null);

  return NextResponse.json({
    phone,
    totalOrders: total,
    delivered,
    cancelled,
    returned,
    riskScore,
    riskLevel,
    labelBn,
    decision: riskDecision?.decision ?? "auto_approve",
    advanceRequiredBdt: riskDecision?.advanceRequiredBdt ?? 0,
    customerMessageBn: riskDecision?.customerMessageBn ?? "",
    courierApiConnected: Boolean(process.env.STEADFAST_API_KEY || process.env.PATHAO_CLIENT_ID),
    recentOrders: rows.slice(0, 10),
  });
}
