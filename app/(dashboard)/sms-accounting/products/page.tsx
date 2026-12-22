/**
 * /sms-accounting/products — Product-wise Report
 * Shows per-product: Quantity Sold, Total Sales
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsTransactions } from "@/db/schema.sms";
import { and, count, desc, eq, not, sql, sum } from "drizzle-orm";
import Link from "next/link";

export default async function ProductsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  const rows = await db
    .select({
      productName: smsTransactions.productName,
      quantitySold: sum(smsTransactions.quantity),
      totalSales: sum(smsTransactions.totalAmount),
      txCount: count(),
    })
    .from(smsTransactions)
    .where(
      and(
        eq(smsTransactions.workspaceId, wsId),
        eq(smsTransactions.transactionType, "SALE"),
        not(eq(smsTransactions.status, "rejected")),
        not(eq(smsTransactions.status, "ignored")),
        not(sql`${smsTransactions.productName} IS NULL`)
      )
    )
    .groupBy(smsTransactions.productName)
    .orderBy(desc(sum(smsTransactions.totalAmount)));

  function fmt(val: string | null | undefined) {
    if (!val) return "৳০";
    const n = parseFloat(val);
    if (isNaN(n)) return "৳০";
    return "৳" + n.toLocaleString("bn-BD", { maximumFractionDigits: 0 });
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            📦 পণ্য হিসাব
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            পণ্য অনুযায়ী বিক্রির পরিমাণ ও মোট আয়।
          </p>
        </div>
        <Link href="/sms-accounting" className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline">
          ← ড্যাশবোর্ড
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-10 text-center">
          <p className="text-xs text-neutral-400 dark:text-neutral-500">
            SMS থেকে এখনো কোনো পণ্যের নাম শনাক্ত হয়নি।
          </p>
          <p className="text-[10px] text-neutral-400 mt-1">
            SMS-এ &quot;Product A&quot;, &quot;পণ্য X&quot; ধরনের নাম থাকলে স্বয়ংক্রিয়ভাবে শনাক্ত হবে।
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50">
                  {["পণ্য", "মোট পরিমাণ (pcs)", "মোট বিক্রয়", "লেনদেন সংখ্যা"].map((h) => (
                    <th key={h} className="text-left px-4 py-3 text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {rows.map((row, i) => (
                  <tr key={i} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition">
                    <td className="px-4 py-3 font-semibold text-neutral-900 dark:text-neutral-100">
                      {row.productName ?? "অজানা"}
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-700 dark:text-neutral-300">
                      {row.quantitySold ? Number(row.quantitySold).toLocaleString() : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                      {fmt(row.totalSales)}
                    </td>
                    <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                      {Number(row.txCount).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
