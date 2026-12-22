import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { and, eq } from "drizzle-orm";
import { restockOrderItems } from "@/lib/ecommerce/orders";

const PatchOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120).optional(),
  customerPhone: z.string().trim().min(6).max(32).optional(),
  deliveryAddress: z.string().trim().min(3).max(400).optional(),
  deliveryCity: z.string().trim().max(80).optional(),
  deliveryFee: z.coerce.number().min(0).max(5000).optional(),
  paidAmount: z.coerce.number().min(0).max(10000000).optional(),
  paymentStatus: z.enum(["unpaid", "pending", "due", "partial", "paid", "collected", "refunded"]).optional(),
  paymentMethod: z.enum(["cod", "bkash", "nagad", "rocket", "bank"]).optional(),
  customerNotes: z.string().trim().max(500).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
});

export async function PATCH(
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

  const rawBody = await req.json().catch(() => ({}));
  const parsed = PatchOrderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid order update payload" }, { status: 400 });
  }

  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const data = parsed.data;
  const subtotal = Number(existing.subtotal);
  const discount = Number(existing.discount);
  const deliveryFee = data.deliveryFee !== undefined ? data.deliveryFee : Number(existing.deliveryFee);
  const totalAmount = Math.max(0, Math.round((subtotal - discount + deliveryFee) * 100) / 100);
  const paidAmount = data.paidAmount !== undefined ? Math.min(totalAmount, Math.max(0, data.paidAmount)) : Number(existing.paidAmount);
  const dueAmount = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);

  const updateSet: Record<string, unknown> = {
    deliveryFee: deliveryFee.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
    paidAmount: paidAmount.toFixed(2),
    dueAmount: dueAmount.toFixed(2),
    updatedAt: new Date(),
  };
  if (data.customerName !== undefined) updateSet.customerName = data.customerName;
  if (data.customerPhone !== undefined) updateSet.customerPhone = data.customerPhone;
  if (data.deliveryAddress !== undefined) updateSet.deliveryAddress = data.deliveryAddress;
  if (data.deliveryCity !== undefined) updateSet.deliveryCity = data.deliveryCity;
  if (data.paymentStatus !== undefined) updateSet.paymentStatus = data.paymentStatus;
  if (data.paymentMethod !== undefined) updateSet.paymentMethod = data.paymentMethod;
  if (data.customerNotes !== undefined) updateSet.customerNotes = data.customerNotes || null;
  if (data.internalNotes !== undefined) updateSet.internalNotes = data.internalNotes || null;

  const [updated] = await db
    .update(orders)
    .set(updateSet)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)))
    .returning();

  return NextResponse.json({ success: true, order: updated });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
  }

  const [existing] = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Soft-cancel + restock instead of hard deleting order history
  if (existing.status !== "cancelled" && existing.status !== "returned") {
    await restockOrderItems(workspaceId, id);
  }
  const [cancelled] = await db
    .update(orders)
    .set({ status: "cancelled", cancelReason: "Cancelled by admin", updatedAt: new Date() })
    .where(and(eq(orders.id, id), eq(orders.workspaceId, workspaceId)))
    .returning();

  return NextResponse.json({ success: true, order: cancelled });
}
