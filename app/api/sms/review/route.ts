/**
 * GET  /api/sms/review?workspaceId=...&page=...
 * POST /api/sms/review  → { workspaceId, transactionId, action: "approve"|"reject"|"ignore", updates?: {...} }
 *
 * Review Queue management.
 * Users Approve / Edit+Approve / Ignore SMS transactions from the review queue.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsTransactions, smsTransactionSources } from "@/db/schema.sms";
import { and, eq, count, desc } from "drizzle-orm";
import { z } from "zod";

// ── GET — list items needing review ──────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    if (!workspaceId) return NextResponse.json({ error: "workspaceId required" }, { status: 400 });

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
    const limit = 20;
    const offset = (page - 1) * limit;

    const [rows, [totalRow]] = await Promise.all([
      db
        .select({
          transaction: smsTransactions,
          source: {
            id: smsTransactionSources.id,
            sender: smsTransactionSources.sender,
            direction: smsTransactionSources.direction,
            smsTimestamp: smsTransactionSources.smsTimestamp,
            smsBody: smsTransactionSources.smsBody,
          },
        })
        .from(smsTransactions)
        .leftJoin(
          smsTransactionSources,
          eq(smsTransactionSources.transactionId, smsTransactions.id)
        )
        .where(
          and(
            eq(smsTransactions.workspaceId, workspaceId),
            eq(smsTransactions.needsReview, true),
            eq(smsTransactions.status, "needs_review")
          )
        )
        .orderBy(desc(smsTransactions.smsDate))
        .limit(limit)
        .offset(offset),

      db
        .select({ n: count() })
        .from(smsTransactions)
        .where(
          and(
            eq(smsTransactions.workspaceId, workspaceId),
            eq(smsTransactions.needsReview, true),
            eq(smsTransactions.status, "needs_review")
          )
        ),
    ]);

    return NextResponse.json({
      items: rows,
      pagination: {
        page,
        limit,
        total: Number(totalRow.n),
        pages: Math.ceil(Number(totalRow.n) / limit),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ── POST — approve / reject / ignore ─────────────────────────────────────────
const actionSchema = z.object({
  workspaceId: z.string().uuid(),
  transactionId: z.string().uuid(),
  action: z.enum(["approve", "reject", "ignore"]),
  updates: z.object({
    transactionType: z.enum([
      "SALE", "PAYMENT", "RETURN", "CANCEL", "DUE", "DELIVERY",
      "ORDER", "EXPENSE", "OTHER", "PERSONAL", "UNKNOWN",
    ]).optional(),
    customerName: z.string().nullable().optional(),
    productName: z.string().nullable().optional(),
    quantity: z.number().int().nullable().optional(),
    totalAmount: z.string().nullable().optional(),
    paidAmount: z.string().nullable().optional(),
    dueAmount: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
  }).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const raw = await req.json();
    const parsed = actionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", details: parsed.error.flatten() }, { status: 400 });
    }

    const { workspaceId, transactionId, action, updates } = parsed.data;
    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    const newStatus =
      action === "approve" ? "approved" :
      action === "reject" ? "rejected" :
      "ignored";

    const updatePayload: Partial<typeof smsTransactions.$inferInsert> = {
      status: newStatus,
      needsReview: false,
      updatedAt: new Date(),
      ...(updates ?? {}),
    };

    await db
      .update(smsTransactions)
      .set(updatePayload)
      .where(
        and(
          eq(smsTransactions.id, transactionId),
          eq(smsTransactions.workspaceId, workspaceId)
        )
      );

    return NextResponse.json({ success: true, status: newStatus });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
