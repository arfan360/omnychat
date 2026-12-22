/**
 * GET  /api/sms/transactions?workspaceId=...&type=...&dateFrom=...&dateTo=...&customer=...&page=...
 * POST /api/sms/transactions  (manual transaction creation)
 *
 * List and filter transactions with pagination.
 * Supports date range, type, customer, and status filters.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsTransactions } from "@/db/schema.sms";
import { and, eq, gte, ilike, lte, count, sum, desc } from "drizzle-orm";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    if (!workspaceId) return NextResponse.json({ error: "workspaceId required" }, { status: 400 });

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent", "viewer"]);

    const type = searchParams.get("type");
    const customer = searchParams.get("customer");
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const status = searchParams.get("status");
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
    const limit = 50;
    const offset = (page - 1) * limit;

    // Build where conditions
    const conditions = [eq(smsTransactions.workspaceId, workspaceId)];
    if (type) conditions.push(eq(smsTransactions.transactionType, type as "SALE" | "PAYMENT" | "RETURN" | "CANCEL" | "DUE" | "DELIVERY" | "ORDER" | "EXPENSE" | "OTHER" | "PERSONAL" | "UNKNOWN"));
    if (customer) conditions.push(ilike(smsTransactions.customerName, `%${customer}%`));
    if (status) conditions.push(eq(smsTransactions.status, status as "confirmed" | "needs_review" | "approved" | "rejected" | "ignored"));
    if (dateFrom) conditions.push(gte(smsTransactions.smsDate, new Date(dateFrom)));
    if (dateTo) {
      const end = new Date(dateTo);
      end.setHours(23, 59, 59, 999);
      conditions.push(lte(smsTransactions.smsDate, end));
    }

    const whereClause = and(...conditions);

    // Parallel: list + totals
    const [rows, [totals], [totalCount]] = await Promise.all([
      db
        .select()
        .from(smsTransactions)
        .where(whereClause)
        .orderBy(desc(smsTransactions.smsDate))
        .limit(limit)
        .offset(offset),

      db
        .select({
          totalSales: sum(smsTransactions.totalAmount),
          totalPaid: sum(smsTransactions.paidAmount),
          totalDue: sum(smsTransactions.dueAmount),
          totalReturn: sum(smsTransactions.returnAmount),
          transactionCount: count(),
        })
        .from(smsTransactions)
        .where(whereClause),

      db
        .select({ n: count() })
        .from(smsTransactions)
        .where(whereClause),
    ]);

    return NextResponse.json({
      transactions: rows,
      totals,
      pagination: {
        page,
        limit,
        total: Number(totalCount.n),
        pages: Math.ceil(Number(totalCount.n) / limit),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
