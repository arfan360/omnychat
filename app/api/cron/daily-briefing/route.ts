import { NextRequest, NextResponse } from "next/server";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { workspaces } from "@/db/schema.core";
import { orders, products } from "@/db/schema.ecommerce";
import { channels, contacts } from "@/db/schema.channels";
import { withSystemContext } from "@/lib/db/rls-context";
import { sendTelegramMessage } from "@/lib/telegram/client";

export const runtime = "nodejs";

/**
 * Daily Business Briefing Cron Endpoint.
 * Summarizes last 24h orders, revenue, returns, and low-stock products
 * and logs/sends to connected Telegram owner channels when present.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const activeWorkspaces = await withSystemContext((tx) =>
    tx.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).where(inArray(workspaces.status, ["active", "trial"])).limit(20)
  );

  const briefings: Array<{ workspaceId: string; name: string; sentTelegram: boolean; summary: string }> = [];

  for (const ws of activeWorkspaces) {
    const [wsOrders, lowStock] = await withSystemContext((tx) =>
      Promise.all([
        tx
          .select({ status: orders.status, totalAmount: orders.totalAmount })
          .from(orders)
          .where(and(eq(orders.workspaceId, ws.id), gte(orders.createdAt, since))),
        tx
          .select({ name: products.name, stockQuantity: products.stockQuantity })
          .from(products)
          .where(and(eq(products.workspaceId, ws.id), eq(products.isActive, true), lte(products.stockQuantity, 5)))
          .limit(5),
      ])
    );

    const totalOrders = wsOrders.length;
    const revenue = wsOrders
      .filter((o) => o.status !== "cancelled" && o.status !== "returned")
      .reduce((a, b) => a + Number(b.totalAmount || 0), 0);
    const returns = wsOrders.filter((o) => o.status === "returned").length;
    const lowStockLine =
      lowStock.length > 0
        ? lowStock.map((p) => `• ${p.name} (${p.stockQuantity} পিস)`).join("\n")
        : "সব প্রোডাক্টের স্টক ঠিক আছে।";

    const summary =
      `📊 ${ws.name} — দৈনিক বিজনেস ব্রিফিং\n\n` +
      `🛒 গত ২৪ ঘণ্টার অর্ডার: ${totalOrders}টি\n` +
      `💰 মোট বিক্রি: ৳${Math.round(revenue).toLocaleString()}\n` +
      `↩️ রিটার্ন: ${returns}টি\n\n` +
      `⚠️ লো-স্টক অ্যালার্ট:\n${lowStockLine}`;

    let sentTelegram = false;
    const [tgChannel] = await withSystemContext((tx) =>
      tx
        .select({ id: channels.id })
        .from(channels)
        .where(and(eq(channels.workspaceId, ws.id), eq(channels.channelType, "telegram"), eq(channels.status, "connected")))
        .limit(1)
    );
    if (tgChannel) {
      const [tgContact] = await withSystemContext((tx) =>
        tx
          .select({ externalContactId: contacts.externalContactId })
          .from(contacts)
          .where(and(eq(contacts.workspaceId, ws.id), eq(contacts.channelId, tgChannel.id)))
          .limit(1)
      );
      if (tgContact) {
        const res = await sendTelegramMessage(tgChannel.id, tgContact.externalContactId, summary).catch(() => ({ ok: false as const }));
        sentTelegram = res.ok;
      }
    }

    briefings.push({ workspaceId: ws.id, name: ws.name, sentTelegram, summary });
  }

  return NextResponse.json({ ok: true, count: briefings.length, briefings });
}
