/**
 * /sms-accounting/customers — Customer-wise Report
 * Shows per-customer: Total Sales, Total Paid, Total Due, Total Return, Last Transaction
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsTransactions } from "@/db/schema.sms";
import { and, count, desc, eq, max, not, sql, sum } from "drizzle-orm";
import Link from "next/link";

export default async function CustomersPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  // Aggregate per customer
  const rows = await db
    .select({
      customerName: smsTransactions.customerName,
      totalSales: sum(smsTransactions.totalAmount),
      totalPaid: sum(smsTransactions.paidAmount),
      totalDue: sum(smsTransactions.dueAmount),
      totalReturn: sum(smsTransactions.returnAmount),
      txCount: count(),
      lastTx: max(smsTransactions.smsDate),
    })
    .from(smsTransactions)
    .where(
      and(
        eq(smsTransactions.workspaceId, wsId),
        not(eq(smsTransactions.status, "rejected")),
        not(eq(smsTransactions.status, "ignored")),
        not(sql`${smsTransactions.customerName} IS NULL`)
      )
    )
    .groupBy(smsTransactions.customerName)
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
            👥 কাস্টমার হিসাব
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            কাস্টমার অনুযায়ী বিক্রয়, পেমেন্ট ও বাকির সারসংক্ষেপ।
          </p>
        </div>
        <Link href="/sms-accounting" className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline">
          ← ড্যাশবোর্ড
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-10 text-center">
          <p className="text-xs text-neutral-400 dark:text-neutral-500">
            এখনো কোনো কাস্টমার ডেটা নেই। SMS Import করুন।
          </p>
          <Link href="/sms-accounting/import" className="mt-3 inline-block text-xs text-emerald-600 dark:text-emerald-400 font-semibold hover:underline">
            📥 SMS Import →
          </Link>
        </div>
      ) : (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50">
                  {["কাস্টমার", "মোট বিক্রয়", "মোট পেমেন্ট", "মোট বাকি", "রিটার্ন", "লেনদেন", "সর্বশেষ"].map((h) => (
                    <th key={h} className="text-left px-4 py-3 text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {rows.map((row, i) => {
                  const dueAmt = parseFloat(row.totalDue ?? "0") || 0;
                  return (
                    <tr key={i} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition">
                      <td className="px-4 py-3 font-semibold text-neutral-900 dark:text-neutral-100">
                        {row.customerName ?? "অজানা"}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {fmt(row.totalSales)}
                      </td>
                      <td className="px-4 py-3 font-mono text-blue-600 dark:text-blue-400">
                        {fmt(row.totalPaid)}
                      </td>
                      <td className={`px-4 py-3 font-mono font-bold ${dueAmt > 0 ? "text-amber-600 dark:text-amber-400" : "text-neutral-400"}`}>
                        {fmt(row.totalDue)}
                      </td>
                      <td className="px-4 py-3 font-mono text-red-500 dark:text-red-400">
                        {fmt(row.totalReturn)}
                      </td>
                      <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                        {Number(row.txCount).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                        {row.lastTx
                          ? new Date(row.lastTx).toLocaleDateString("bn-BD", { day: "2-digit", month: "short", year: "numeric" })
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
