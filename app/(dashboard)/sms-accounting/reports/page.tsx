/**
 * /sms-accounting/reports — Accounting Reports & Analytics
 *
 * Provides:
 * - Period Summary (Last 7 Days, Last 30 Days, This Month, All Time)
 * - Daily / Monthly breakdown
 * - Transaction type distribution
 * - Net cash flow calculation (Paid - Returns/Expenses)
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsTransactions } from "@/db/schema.sms";
import { and, count, desc, eq, gte, not, sql, sum } from "drizzle-orm";
import Link from "next/link";

interface SearchParams {
  period?: string; // "7d" | "30d" | "month" | "all"
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;
  const sp = await searchParams;
  const period = sp.period ?? "30d";

  const now = new Date();
  let dateThreshold: Date | null = null;
  if (period === "7d") {
    dateThreshold = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (period === "30d") {
    dateThreshold = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (period === "month") {
    dateThreshold = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  const baseConditions = [
    eq(smsTransactions.workspaceId, wsId),
    not(eq(smsTransactions.status, "rejected")),
    not(eq(smsTransactions.status, "ignored")),
  ];

  if (dateThreshold) {
    baseConditions.push(gte(smsTransactions.smsDate, dateThreshold));
  }

  // 1. Overall Aggregated Totals
  const [totals] = await db
    .select({
      totalSales: sum(smsTransactions.totalAmount),
      totalPaid: sum(smsTransactions.paidAmount),
      totalDue: sum(smsTransactions.dueAmount),
      totalReturn: sum(smsTransactions.returnAmount),
      count: count(),
    })
    .from(smsTransactions)
    .where(and(...baseConditions));

  const sales = parseFloat(totals?.totalSales ?? "0");
  const paid = parseFloat(totals?.totalPaid ?? "0");
  const due = parseFloat(totals?.totalDue ?? "0");
  const returns = parseFloat(totals?.totalReturn ?? "0");
  const netCash = paid - returns;

  // 2. Type-wise breakdown
  const typeBreakdown = await db
    .select({
      type: smsTransactions.transactionType,
      txCount: count(),
      sumTotal: sum(smsTransactions.totalAmount),
      sumPaid: sum(smsTransactions.paidAmount),
      sumDue: sum(smsTransactions.dueAmount),
    })
    .from(smsTransactions)
    .where(and(...baseConditions))
    .groupBy(smsTransactions.transactionType)
    .orderBy(desc(count()));

  // 3. Daily breakdown (recent 14 days)
  const dailyBreakdown = await db
    .select({
      day: sql<string>`TO_CHAR(${smsTransactions.smsDate}, 'YYYY-MM-DD')`,
      dayCount: count(),
      daySales: sum(smsTransactions.totalAmount),
      dayPaid: sum(smsTransactions.paidAmount),
      dayDue: sum(smsTransactions.dueAmount),
    })
    .from(smsTransactions)
    .where(and(...baseConditions))
    .groupBy(sql`TO_CHAR(${smsTransactions.smsDate}, 'YYYY-MM-DD')`)
    .orderBy(desc(sql`TO_CHAR(${smsTransactions.smsDate}, 'YYYY-MM-DD')`))
    .limit(14);

  return (
    <div className="space-y-6 p-6">
      {/* Breadcrumb & Heading */}
      <div>
        <Link
          href="/sms-accounting"
          className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline"
        >
          ← SMS Accounting ড্যাশবোর্ড
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              হিসাব ও বিক্রয় রিপোর্ট (Reports)
            </h1>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              SMS থেকে সংগৃহীত বিক্রয়, কালেকশন, বাকি এবং ক্যাশ ফ্লো-এর পূর্ণাঙ্গ পরিসংখ্যান।
            </p>
          </div>

          {/* Period selector */}
          <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-800 p-1 text-xs">
            <Link
              href="/sms-accounting/reports?period=7d"
              className={`rounded-md px-3 py-1 font-medium transition ${
                period === "7d"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              ৭ দিন
            </Link>
            <Link
              href="/sms-accounting/reports?period=30d"
              className={`rounded-md px-3 py-1 font-medium transition ${
                period === "30d"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              ৩০ দিন
            </Link>
            <Link
              href="/sms-accounting/reports?period=month"
              className={`rounded-md px-3 py-1 font-medium transition ${
                period === "month"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              চলতি মাস
            </Link>
            <Link
              href="/sms-accounting/reports?period=all"
              className={`rounded-md px-3 py-1 font-medium transition ${
                period === "all"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              সর্বমোট
            </Link>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">মোট বিক্রয়</span>
          <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            ৳{sales.toLocaleString()}
          </div>
          <span className="mt-1 block text-[11px] text-neutral-400">মোট বিক্রয় লেনদেন</span>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">জমা / কালেকশন</span>
          <div className="mt-2 text-2xl font-bold text-blue-600 dark:text-blue-400">
            ৳{paid.toLocaleString()}
          </div>
          <span className="mt-1 block text-[11px] text-neutral-400">গ্রাহক হতে প্রাপ্ত অর্থ</span>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">মোট বাকি (Due)</span>
          <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
            ৳{due.toLocaleString()}
          </div>
          <span className="mt-1 block text-[11px] text-neutral-400">বকেয়া পাওনা</span>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">ফেরত / Return</span>
          <div className="mt-2 text-2xl font-bold text-purple-600 dark:text-purple-400">
            ৳{returns.toLocaleString()}
          </div>
          <span className="mt-1 block text-[11px] text-neutral-400">পণ্য ফেরত মূল্য</span>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">নেট ক্যাশ ফ্লো</span>
          <div className="mt-2 text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            ৳{netCash.toLocaleString()}
          </div>
          <span className="mt-1 block text-[11px] text-neutral-400">প্রাপ্ত অর্থ - ফেরত</span>
        </div>
      </div>

      {/* Breakdown grids */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Transaction Types */}
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wide">
            লেনদেনের ক্যাটাগরিভিত্তিক বিভাজন
          </h2>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {typeBreakdown.length === 0 ? (
              <p className="py-4 text-xs text-neutral-500 text-center">কোনো তথ্য নেই</p>
            ) : (
              typeBreakdown.map((tb) => (
                <div key={tb.type} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                      {tb.type}
                    </span>
                    <span className="rounded-full bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-600 dark:text-neutral-400">
                      {tb.txCount} টি
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-neutral-900 dark:text-neutral-100">
                      ৳{parseFloat(tb.sumTotal ?? tb.sumPaid ?? "0").toLocaleString()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Daily Breakdown */}
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wide">
            দৈনিক লেনদেনের সারাংশ (সর্বশেষ ১৪ দিন)
          </h2>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[360px] overflow-y-auto">
            {dailyBreakdown.length === 0 ? (
              <p className="py-4 text-xs text-neutral-500 text-center">কোনো তথ্য নেই</p>
            ) : (
              dailyBreakdown.map((dbRow) => (
                <div key={dbRow.day} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100 font-mono">
                      {dbRow.day}
                    </span>
                    <span className="ml-2 text-neutral-400 text-[10px]">
                      ({dbRow.dayCount} টি SMS)
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-right">
                    <div>
                      <span className="text-[10px] text-neutral-400 block">বিক্রয়:</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        ৳{parseFloat(dbRow.daySales ?? "0").toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-neutral-400 block">কালেকশন:</span>
                      <span className="font-bold text-blue-600 dark:text-blue-400">
                        ৳{parseFloat(dbRow.dayPaid ?? "0").toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
