import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { resellerEscrowLedger } from "@/db/schema.v5";
import { holdResellerCommissionEscrow, transitionResellerEscrow } from "@/lib/resellers/escrow";

const HoldSchema = z.object({
  resellerId: z.string().uuid(),
  orderId: z.string().uuid(),
  note: z.string().trim().max(400).optional(),
});

const TransitionSchema = z.object({
  escrowId: z.string().uuid(),
  action: z.enum(["release", "reverse", "settle"]),
  payoutReference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(400).optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const [ledger, eligibleOrders] = await Promise.all([
    db
      .select()
      .from(resellerEscrowLedger)
      .where(eq(resellerEscrowLedger.workspaceId, wsId))
      .orderBy(desc(resellerEscrowLedger.createdAt))
      .limit(100),
    db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        totalAmount: orders.totalAmount,
        status: orders.status,
      })
      .from(orders)
      .where(eq(orders.workspaceId, wsId))
      .orderBy(desc(orders.createdAt))
      .limit(40),
  ]);

  const totals = { held: 0, released: 0, settled: 0, reversed: 0 };
  for (const row of ledger) {
    const val = Number(row.commissionAmountBdt || 0);
    if (row.escrowStatus === "held") totals.held += val;
    else if (row.escrowStatus === "released") totals.released += val;
    else if (row.escrowStatus === "settled") totals.settled += val;
    else if (row.escrowStatus === "reversed") totals.reversed += val;
  }

  return NextResponse.json({ ok: true, ledger, totals, eligibleOrders });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = HoldSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক রিসেলার ও অর্ডার দিন।" }, { status: 400 });

  const res = await holdResellerCommissionEscrow({
    workspaceId: wsId,
    resellerId: parsed.data.resellerId,
    orderId: parsed.data.orderId,
    note: parsed.data.note,
  });
  return NextResponse.json(res, { status: res.ok ? 201 : 400 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = TransitionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid escrow transition payload" }, { status: 400 });

  const res = await transitionResellerEscrow({
    workspaceId: wsId,
    escrowId: parsed.data.escrowId,
    action: parsed.data.action,
    payoutReference: parsed.data.payoutReference,
    note: parsed.data.note,
  });
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
