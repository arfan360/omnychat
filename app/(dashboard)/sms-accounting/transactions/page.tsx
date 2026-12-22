/**
 * /sms-accounting/transactions — All Transactions
 *
 * Filterable transaction list with:
 * - Type filter (SALE / PAYMENT / RETURN / etc.)
 * - Date range filter
 * - Customer search
 * - Source SMS viewer per transaction
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsTransactions, smsTransactionSources } from "@/db/schema.sms";
import { and, count, desc, eq, gte, ilike, lte, not, sum } from "drizzle-orm";
import Link from "next/link";

interface SearchParams {
  type?: string;
  customer?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: string;
}

export default async function TransactionsPage({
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

  const type = sp.type ?? "";
  const customer = sp.customer ?? "";
  const dateFrom = sp.dateFrom ?? "";
  const dateTo = sp.dateTo ?? "";
  const page = Math.max(1, parseInt(sp.page ?? "1", 10));
  const limit = 30;
  const offset = (page - 1) * limit;

  const conditions = [
    eq(smsTransactions.workspaceId, wsId),
    not(eq(smsTransactions.status, "rejected")),
    not(eq(smsTransactions.status, "ignored")),
  ];

  if (type) conditions.push(eq(smsTransactions.transactionType, type as "SALE" | "PAYMENT" | "RETURN" | "CANCEL" | "DUE" | "DELIVERY" | "ORDER" | "EXPENSE" | "OTHER" | "PERSONAL" | "UNKNOWN"));
  if (customer) conditions.push(ilike(smsTransactions.customerName, `%${customer}%`));
  if (dateFrom) conditions.push(gte(smsTransactions.smsDate, new Date(dateFrom)));
  if (dateTo) {
    const end = new Date(dateTo);
    end.setHours(23, 59, 59, 999);
    conditions.push(lte(smsTransactions.smsDate, end));
  }

  const whereClause = and(...conditions);

  const [rows, [totals], [totalCount]] = await Promise.all([
    db
      .select({
        tx: smsTransactions,
        source: {
          sender: smsTransactionSources.sender,
          direction: smsTransactionSources.direction,
          smsBody: smsTransactionSources.smsBody,
          smsTimestamp: smsTransactionSources.smsTimestamp,
        },
      })
      .from(smsTransactions)
      .leftJoin(smsTransactionSources, eq(smsTransactionSources.transactionId, smsTransactions.id))
      .where(whereClause)
      .orderBy(desc(smsTransactions.smsDate))
      .limit(limit)
      .offset(offset),

    db
      .select({
        totalSales: sum(smsTransactions.totalAmount),
        totalPaid: sum(smsTransactions.paidAmount),
        totalDue: sum(smsTransactions.dueAmount),
      })
      .from(smsTransactions)
      .where(whereClause),

    db.select({ n: count() }).from(smsTransactions).where(whereClause),
  ]);

  const totalPages = Math.ceil(Number(totalCount.n) / limit);

  function fmt(val: string | null | undefined) {
    if (!val) return "—";
    const n = parseFloat(val);
    if (isNaN(n)) return "—";
    return "৳" + n.toLocaleString("bn-BD", { maximumFractionDigits: 0 });
  }

  const typeColors: Record<string, string> = {
    SALE: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    PAYMENT: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
    RETURN: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
    DUE: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    CANCEL: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
    DELIVERY: "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300",
    ORDER: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
    EXPENSE: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
    UNKNOWN: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            📋 সকল লেনদেন
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            মোট {Number(totalCount.n).toLocaleString()} টি লেনদেন
          </p>
        </div>
        <Link href="/sms-accounting" className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline">
          ← ড্যাশবোর্ড
        </Link>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "মোট বিক্রয়", value: fmt(totals?.totalSales), color: "text-emerald-600 dark:text-emerald-400" },
          { label: "মোট পেমেন্ট", value: fmt(totals?.totalPaid), color: "text-blue-600 dark:text-blue-400" },
          { label: "মোট বাকি", value: fmt(totals?.totalDue), color: "text-amber-600 dark:text-amber-400" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-center">
            <p className={`text-base font-bold font-mono ${s.color}`}>{s.value}</p>
            <p className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <form method="GET" className="flex flex-wrap gap-2 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 dark:text-neutral-400">ধরন</label>
          <select
            name="type"
            defaultValue={type}
            className="text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg px-2 py-1.5"
          >
            <option value="">সব ধরন</option>
            {["SALE", "PAYMENT", "RETURN", "CANCEL", "DUE", "DELIVERY", "ORDER", "EXPENSE", "UNKNOWN"].map(
              (t) => <option key={t} value={t}>{t}</option>
            )}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 dark:text-neutral-400">কাস্টমার</label>
          <input
            name="customer"
            defaultValue={customer}
            placeholder="নাম খুঁজুন..."
            className="text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg px-2 py-1.5 w-40"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 dark:text-neutral-400">শুরু তারিখ</label>
          <input type="date" name="dateFrom" defaultValue={dateFrom}
            className="text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg px-2 py-1.5" />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 dark:text-neutral-400">শেষ তারিখ</label>
          <input type="date" name="dateTo" defaultValue={dateTo}
            className="text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg px-2 py-1.5" />
        </div>

        <button type="submit" className="text-xs bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 font-semibold px-3 py-1.5 rounded-lg cursor-pointer hover:opacity-90 transition">
          ফিল্টার করুন
        </button>
        <Link href="/sms-accounting/transactions" className="text-xs text-neutral-500 dark:text-neutral-400 hover:underline py-1.5">
          রিসেট
        </Link>
      </form>

      {/* Transactions Table */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
        {rows.length === 0 ? (
          <p className="text-xs text-neutral-400 dark:text-neutral-500 text-center py-10">
            কোনো লেনদেন পাওয়া যায়নি।
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50">
                  {["তারিখ", "ধরন", "কাস্টমার", "মোট", "পেমেন্ট", "বাকি", "দিকনির্দেশ", "Source SMS"].map((h) => (
                    <th key={h} className="text-left px-3 py-2.5 text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {rows.map((row) => {
                  const tx = row.tx;
                  const src = row.source;
                  return (
                    <tr key={tx.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition">
                      <td className="px-3 py-2.5 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {tx.smsDate
                          ? new Date(tx.smsDate).toLocaleDateString("bn-BD", { day: "2-digit", month: "short", year: "numeric" })
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${typeColors[tx.transactionType] ?? typeColors.UNKNOWN}`}>
                          {tx.transactionType}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-neutral-900 dark:text-neutral-100 max-w-[140px] truncate">
                        {tx.customerName ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                        {fmt(tx.totalAmount)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {fmt(tx.paidAmount)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-amber-600 dark:text-amber-400 whitespace-nowrap">
                        {fmt(tx.dueAmount)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          tx.direction === "INBOX"
                            ? "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300"
                            : "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"
                        }`}>
                          {tx.direction === "INBOX" ? "📨 Inbox" : "📤 Sent"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-[200px]">
                        {src?.smsBody ? (
                          <span className="text-neutral-500 dark:text-neutral-400 text-[10px] truncate block max-w-[190px]" title={src.smsBody}>
                            {src.smsBody.slice(0, 60)}{src.smsBody.length > 60 ? "…" : ""}
                          </span>
                        ) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          {page > 1 && (
            <Link
              href={`/sms-accounting/transactions?type=${type}&customer=${customer}&dateFrom=${dateFrom}&dateTo=${dateTo}&page=${page - 1}`}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
            >
              ← আগে
            </Link>
          )}
          <span className="text-neutral-500 dark:text-neutral-400">
            {page} / {totalPages}
          </span>
          {page < totalPages && (
            <Link
              href={`/sms-accounting/transactions?type=${type}&customer=${customer}&dateFrom=${dateFrom}&dateTo=${dateTo}&page=${page + 1}`}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
            >
              পরে →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
