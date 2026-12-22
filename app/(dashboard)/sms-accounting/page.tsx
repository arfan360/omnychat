/**
 * /sms-accounting — SMS Accounting Dashboard
 *
 * Main overview page showing:
 * - Total Sales / Payments / Due / Return
 * - Date filter
 * - Quick links to sub-pages
 *
 * Follows the same server-component pattern as /analytics/page.tsx
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  smsTransactions,
  smsImportSessions,
} from "@/db/schema.sms";
import { and, count, eq, not, sum } from "drizzle-orm";
import Link from "next/link";

export default async function SmsAccountingPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  // Fetch summary stats (all-time, confirmed/approved only)
  const [
    [totalSalesRow],
    [totalPaymentsRow],
    [totalDueRow],
    [totalReturnRow],
    [txCount],
    [reviewPending],
    lastImport,
  ] = await Promise.all([
    db
      .select({ total: sum(smsTransactions.totalAmount) })
      .from(smsTransactions)
      .where(
        and(
          eq(smsTransactions.workspaceId, wsId),
          eq(smsTransactions.transactionType, "SALE"),
          not(eq(smsTransactions.status, "rejected")),
          not(eq(smsTransactions.status, "ignored"))
        )
      ),
    db
      .select({ total: sum(smsTransactions.paidAmount) })
      .from(smsTransactions)
      .where(
        and(
          eq(smsTransactions.workspaceId, wsId),
          not(eq(smsTransactions.status, "rejected")),
          not(eq(smsTransactions.status, "ignored"))
        )
      ),
    db
      .select({ total: sum(smsTransactions.dueAmount) })
      .from(smsTransactions)
      .where(
        and(
          eq(smsTransactions.workspaceId, wsId),
          not(eq(smsTransactions.status, "rejected")),
          not(eq(smsTransactions.status, "ignored"))
        )
      ),
    db
      .select({ total: sum(smsTransactions.returnAmount) })
      .from(smsTransactions)
      .where(
        and(
          eq(smsTransactions.workspaceId, wsId),
          not(eq(smsTransactions.status, "rejected")),
          not(eq(smsTransactions.status, "ignored"))
        )
      ),
    db
      .select({ n: count() })
      .from(smsTransactions)
      .where(eq(smsTransactions.workspaceId, wsId)),
    db
      .select({ n: count() })
      .from(smsTransactions)
      .where(
        and(
          eq(smsTransactions.workspaceId, wsId),
          eq(smsTransactions.needsReview, true),
          eq(smsTransactions.status, "needs_review")
        )
      ),
    db
      .select({
        id: smsImportSessions.id,
        status: smsImportSessions.status,
        totalFound: smsImportSessions.totalFound,
        totalProcessed: smsImportSessions.totalProcessed,
        businessSmsFound: smsImportSessions.businessSmsFound,
        salesFound: smsImportSessions.salesFound,
        paymentsFound: smsImportSessions.paymentsFound,
        startedAt: smsImportSessions.startedAt,
        completedAt: smsImportSessions.completedAt,
      })
      .from(smsImportSessions)
      .where(eq(smsImportSessions.workspaceId, wsId))
      .orderBy(smsImportSessions.startedAt)
      .limit(1),
  ]);

  function fmt(val: string | null | undefined): string {
    if (!val) return "৳০";
    const n = parseFloat(val);
    if (isNaN(n)) return "৳০";
    return "৳" + n.toLocaleString("bn-BD", { maximumFractionDigits: 0 });
  }

  const totalSales = fmt(totalSalesRow?.total);
  const totalPayments = fmt(totalPaymentsRow?.total);
  const totalDue = fmt(totalDueRow?.total);
  const totalReturn = fmt(totalReturnRow?.total);
  const txTotal = Number(txCount?.n ?? 0);
  const reviewCount = Number(reviewPending?.n ?? 0);
  const lastSession = lastImport[0] ?? null;

  const metricCards = [
    {
      label: "মোট বিক্রয়",
      sub: "Total Sales",
      value: totalSales,
      icon: "🛒",
      border: "border-emerald-200 dark:border-emerald-900/50",
      bg: "from-emerald-50 dark:from-emerald-950/30",
      val: "text-emerald-700 dark:text-emerald-300",
    },
    {
      label: "মোট প্রাপ্তি",
      sub: "Total Payments",
      value: totalPayments,
      icon: "💰",
      border: "border-blue-200 dark:border-blue-900/50",
      bg: "from-blue-50 dark:from-blue-950/30",
      val: "text-blue-700 dark:text-blue-300",
    },
    {
      label: "মোট বাকি",
      sub: "Total Due",
      value: totalDue,
      icon: "⏳",
      border: "border-amber-200 dark:border-amber-900/50",
      bg: "from-amber-50 dark:from-amber-950/30",
      val: "text-amber-700 dark:text-amber-300",
    },
    {
      label: "মোট রিটার্ন",
      sub: "Total Return",
      value: totalReturn,
      icon: "↩️",
      border: "border-red-200 dark:border-red-900/50",
      bg: "from-red-50 dark:from-red-950/30",
      val: "text-red-700 dark:text-red-300",
    },
  ];

  const quickLinks = [
    { href: "/sms-accounting/import", label: "পুরোনো SMS Import", icon: "📥", desc: "হাজার হাজার পুরোনো SMS import করুন" },
    { href: "/sms-accounting/transactions", label: "সকল লেনদেন", icon: "📋", desc: `${txTotal} টি লেনদেন` },
    { href: "/sms-accounting/customers", label: "কাস্টমার রিপোর্ট", icon: "👥", desc: "কাস্টমার অনুযায়ী হিসাব" },
    { href: "/sms-accounting/products", label: "পণ্য রিপোর্ট", icon: "📦", desc: "পণ্য অনুযায়ী হিসাব" },
    {
      href: "/sms-accounting/review",
      label: "রিভিউ কিউ",
      icon: "🔍",
      desc: `${reviewCount} টি বাকি`,
      badge: reviewCount > 0 ? reviewCount : null,
    },
    { href: "/sms-accounting/reports", label: "রিপোর্ট", icon: "📊", desc: "দৈনিক / সাপ্তাহিক / মাসিক" },
    { href: "/sms-accounting/settings", label: "সেটিংস", icon: "⚙️", desc: "ফিল্টার ও কনফিগারেশন" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-gradient-to-br from-white via-neutral-50 to-emerald-50/40 dark:from-neutral-900 dark:via-neutral-900 dark:to-emerald-950/20 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl">📱</span>
            <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              SMS হিসাব ও বিক্রয়
            </h1>
          </div>
          <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            ফোনের SMS থেকে স্বয়ংক্রিয়ভাবে বিক্রয়, পেমেন্ট ও বাকির হিসাব।
          </p>
        </div>
        <Link
          href="/sms-accounting/import"
          className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition"
        >
          📥 পুরোনো SMS Import
        </Link>
      </div>

      {/* Last import info */}
      {lastSession && (
        <div className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-3 ${
          lastSession.status === "running"
            ? "border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20"
            : lastSession.status === "completed"
            ? "border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20"
            : "border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900"
        }`}>
          <span className="text-lg">
            {lastSession.status === "running" ? "⏳" : lastSession.status === "completed" ? "✅" : "📊"}
          </span>
          <div>
            <p className="font-semibold text-neutral-900 dark:text-neutral-100">
              {lastSession.status === "running" ? "Import চলছে..." :
               lastSession.status === "completed" ? "সর্বশেষ Import সম্পন্ন" : "Import Status"}
            </p>
            <p className="text-neutral-500 dark:text-neutral-400">
              মোট: {lastSession.totalFound?.toLocaleString()} SMS | ব্যবসায়িক: {lastSession.businessSmsFound?.toLocaleString()} | বিক্রয়: {lastSession.salesFound?.toLocaleString()}
            </p>
          </div>
          {lastSession.status === "running" && (
            <Link href="/sms-accounting/import" className="ml-auto text-blue-600 dark:text-blue-400 font-semibold hover:underline">
              দেখুন →
            </Link>
          )}
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        {metricCards.map((c) => (
          <div
            key={c.label}
            className={`rounded-2xl border ${c.border} bg-gradient-to-br ${c.bg} to-white dark:to-neutral-900 p-4 shadow-xs hover:shadow-sm transition`}
          >
            <span className="text-xl">{c.icon}</span>
            <p className={`text-xl md:text-2xl font-bold mt-2 ${c.val} font-mono`}>{c.value}</p>
            <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">{c.label}</p>
            <p className="text-[10px] text-neutral-500 dark:text-neutral-500 mt-0.5">{c.sub}</p>
          </div>
        ))}
      </div>

      {/* Transaction Count */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-4 py-3 text-xs text-neutral-500 dark:text-neutral-400">
        📊 মোট <span className="font-bold text-neutral-700 dark:text-neutral-300">{txTotal.toLocaleString()}</span> টি লেনদেন — সব ডেটা আপনার Neon PostgreSQL ডেটাবেস থেকে সরাসরি।
      </div>

      {/* Quick Links Grid */}
      <div>
        <h2 className="text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-3">দ্রুত অ্যাক্সেস</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {quickLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="relative flex flex-col gap-1 p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 hover:shadow-sm transition"
            >
              {link.badge && (
                <span className="absolute top-2 right-2 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                  {link.badge}
                </span>
              )}
              <span className="text-xl">{link.icon}</span>
              <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">{link.label}</p>
              <p className="text-[10px] text-neutral-500 dark:text-neutral-400">{link.desc}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
