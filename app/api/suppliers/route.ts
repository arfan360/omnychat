import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, lte } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { products } from "@/db/schema.ecommerce";
import { suppliers, restockAlerts } from "@/db/schema.v4";

const SupplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
  address: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
});

const AlertStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["open", "ordered", "received"]),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const [supplierRows, alertRows, lowStockProducts] = await Promise.all([
    db.select().from(suppliers).where(eq(suppliers.workspaceId, wsId)).orderBy(desc(suppliers.createdAt)),
    db.select().from(restockAlerts).where(eq(restockAlerts.workspaceId, wsId)).orderBy(desc(restockAlerts.createdAt)),
    db
      .select({ id: products.id, name: products.name, stockQuantity: products.stockQuantity, category: products.category })
      .from(products)
      .where(and(eq(products.workspaceId, wsId), eq(products.isActive, true), lte(products.stockQuantity, 10)))
      .orderBy(products.stockQuantity),
  ]);

  return NextResponse.json({
    ok: true,
    suppliers: supplierRows,
    alerts: alertRows,
    lowStockProducts,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const body = (await req.json().catch(() => ({}))) as { type?: string; productId?: string; productName?: string; currentStock?: number; suggestedQty?: number; supplierId?: string };

  if (body.type === "restock_alert") {
    if (!body.productName) return NextResponse.json({ error: "Product name required" }, { status: 400 });
    const [alert] = await db
      .insert(restockAlerts)
      .values({
        workspaceId: wsId,
        productId: body.productId || null,
        supplierId: body.supplierId || null,
        productName: body.productName,
        currentStock: Number(body.currentStock ?? 0),
        suggestedQty: Math.max(1, Number(body.suggestedQty ?? 20)),
        status: "open",
      })
      .returning();
    return NextResponse.json({ ok: true, alert }, { status: 201 });
  }

  const parsed = SupplierSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "সঠিক সাপ্লায়ার তথ্য দিন।" }, { status: 400 });

  const [supplier] = await db
    .insert(suppliers)
    .values({
      workspaceId: wsId,
      name: parsed.data.name,
      phone: parsed.data.phone || null,
      email: parsed.data.email || null,
      address: parsed.data.address || null,
      notes: parsed.data.notes || null,
    })
    .returning();

  return NextResponse.json({ ok: true, supplier }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = AlertStatusSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const [updated] = await db
    .update(restockAlerts)
    .set({ status: parsed.data.status })
    .where(and(eq(restockAlerts.id, parsed.data.id), eq(restockAlerts.workspaceId, wsId)))
    .returning();
  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, alert: updated });
}
