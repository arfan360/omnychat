import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders, orderItems } from "@/db/schema.ecommerce";
import { adSpendDaily } from "@/db/schema.v4";

const AdSpendSchema = z.object({
  spendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  platform: z.enum(["facebook", "tiktok", "google"]).default("facebook"),
  amountBdt: z.coerce.number().min(0).max(10000000),
  note: z.string().trim().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const days = Math.min(90, Math.max(1, Number(new URL(req.url).searchParams.get("days") || "30")));
  const since = new Date(Date.now() - days * 86_400_000);
  const sinceStr = since.toISOString().slice(0, 10);

  const [orderRows, spendRows] = await Promise.all([
    db
      .select({
        id: orders.id,
        status: orders.status,
        subtotal: orders.subtotal,
        discount: orders.discount,
        deliveryFee: orders.deliveryFee,
        totalAmount: orders.totalAmount,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(and(eq(orders.workspaceId, wsId), gte(orders.createdAt, since))),
    db
      .select()
      .from(adSpendDaily)
      .where(and(eq(adSpendDaily.workspaceId, wsId), gte(adSpendDaily.spendDate, sinceStr)))
      .orderBy(desc(adSpendDaily.spendDate)),
  ]);

  let grossRevenue = 0;
  let deliveryCost = 0;
  let returnLoss = 0;
  let deliveredCount = 0;
  let returnedCount = 0;
  let cancelledCount = 0;
  const activeOrderIds: string[] = [];

  for (const o of orderRows) {
    if (o.status === "delivered") {
      grossRevenue += Number(o.totalAmount);
      deliveryCost += Number(o.deliveryFee);
      deliveredCount++;
      activeOrderIds.push(o.id);
    } else if (o.status === "returned") {
      returnLoss += Number(o.deliveryFee) * 2; // return freight both ways estimate
      returnedCount++;
    } else if (o.status === "cancelled") {
      cancelledCount++;
    } else {
      activeOrderIds.push(o.id);
    }
  }

  // Pull COGS from products.cost_price_bdt if populated
  let cogs = 0;
  if (activeOrderIds.length > 0) {
    const costRes = await db.execute(sql`
      SELECT COALESCE(SUM(oi.quantity * COALESCE(p.cost_price_bdt, 0)), 0)::numeric AS cogs
      FROM public.order_items oi
      LEFT JOIN public.products p ON p.id = oi.product_id AND p.workspace_id = ${wsId}
      WHERE oi.order_id = ANY(${sql.raw(`ARRAY[${activeOrderIds.map((id) => `'${id}'::uuid`).join(",")}]`)})
    `);
    const firstRow = (costRes as unknown as Array<{ cogs?: string | number }>)[0];
    cogs = Number(firstRow?.cogs || 0);
  }
  void orderItems;
  void inArray;

  const adSpend = spendRows.reduce((acc, s) => acc + Number(s.amountBdt || 0), 0);
  const netProfit = Math.round((grossRevenue - cogs - deliveryCost - returnLoss - adSpend) * 100) / 100;

  return NextResponse.json({
    ok: true,
    days,
    summary: {
      totalOrders: orderRows.length,
      deliveredCount,
      returnedCount,
      cancelledCount,
      grossRevenue: Math.round(grossRevenue * 100) / 100,
      cogs: Math.round(cogs * 100) / 100,
      deliveryCost: Math.round(deliveryCost * 100) / 100,
      returnLoss: Math.round(returnLoss * 100) / 100,
      adSpend: Math.round(adSpend * 100) / 100,
      netProfit,
    },
    adSpendEntries: spendRows,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = AdSpendSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক তারিখ ও অ্যাড খরচ দিন।" }, { status: 400 });

  const d = parsed.data;
  const [row] = await db
    .insert(adSpendDaily)
    .values({
      workspaceId: wsId,
      spendDate: d.spendDate,
      platform: d.platform,
      amountBdt: d.amountBdt.toFixed(2),
      note: d.note || null,
    })
    .onConflictDoUpdate({
      target: [adSpendDaily.workspaceId, adSpendDaily.spendDate, adSpendDaily.platform],
      set: {
        amountBdt: d.amountBdt.toFixed(2),
        note: d.note || null,
      },
    })
    .returning();

  return NextResponse.json({ ok: true, entry: row });
}
