"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

interface AdminPayment {
  id: string;
  workspaceName: string;
  requestedByEmail: string;
  planSlug: string;
  amountBdt: string;
  requestedTokens: number | null;
  paymentMethod: string;
  senderNumber: string | null;
  trxId: string;
  receiptDataUrl?: string | null;
  status: string;
  adminNote: string | null;
  createdAt: string;
}

type StatusFilter = "all" | "pending" | "approved" | "rejected";

function fmtDate(val: string) {
  try {
    return new Date(val).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return val;
  }
}

export default function AdminBillingPanel() {
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [tokenGrants, setTokenGrants] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [previewPayment, setPreviewPayment] = useState<AdminPayment | null>(null);

  useEffect(() => {
    if (!previewPayment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewPayment(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [previewPayment]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/billing", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setPayments(d.payments || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const decide = async (paymentId: string, decision: "approved" | "rejected") => {
    const note = (notes[paymentId] ?? "").trim();
    if (decision === "rejected" && note.length < 3) {
      setFeedback({ ok: false, msg: "⚠️ বাতিল করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর) — এটি মার্চেন্টের কাছে মেসেজ হিসেবে যাবে।" });
      return;
    }
    setBusyId(paymentId);
    setFeedback(null);
    const rawTokens = tokenGrants[paymentId]?.trim();
    const grantTokens = rawTokens ? Math.max(0, Math.round(Number(rawTokens))) : undefined;
    try {
      const res = await fetch("/api/admin/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId,
          decision,
          adminNote: note || undefined,
          ...(typeof grantTokens === "number" && Number.isFinite(grantTokens) ? { grantTokens } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ ok: false, msg: d.error || "সিদ্ধান্ত সংরক্ষণ করা যায়নি।" });
      } else {
        setFeedback({
          ok: true,
          msg:
            decision === "approved"
              ? "✅ অনুমোদিত! ব্যালেন্স/কয়েন যোগ হয়ে AI চালু হয়েছে এবং মার্চেন্টকে নোটিফিকেশন পাঠানো হয়েছে।"
              : "📩 প্রত্যাখ্যাত! আপনার লিখিত কারণ মার্চেন্টের কাছে মেসেজ হিসেবে পাঠানো হয়েছে।",
        });
        setPreviewPayment(null);
        await load();
      }
    } finally {
      setBusyId(null);
    }
  };

  const stats = useMemo(() => {
    let approvedTotal = 0;
    let approvedCount = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    const byStore = new Map<
      string,
      { workspaceName: string; email: string; approvedTotal: number; approvedCount: number; pendingCount: number; lastAt: string }
    >();

    for (const p of payments) {
      const amt = Number(p.amountBdt) || 0;
      const cur = byStore.get(p.workspaceName) ?? {
        workspaceName: p.workspaceName,
        email: p.requestedByEmail,
        approvedTotal: 0,
        approvedCount: 0,
        pendingCount: 0,
        lastAt: p.createdAt,
      };
      if (new Date(p.createdAt) > new Date(cur.lastAt)) cur.lastAt = p.createdAt;

      if (p.status === "approved") {
        approvedTotal += amt;
        approvedCount += 1;
        cur.approvedTotal += amt;
        cur.approvedCount += 1;
      } else if (p.status === "pending") {
        pendingTotal += amt;
        pendingCount += 1;
        cur.pendingCount += 1;
      } else if (p.status === "rejected") {
        rejectedCount += 1;
      }
      byStore.set(p.workspaceName, cur);
    }

    const storeRows = Array.from(byStore.values()).sort((a, b) => b.approvedTotal - a.approvedTotal);
    return { approvedTotal, approvedCount, pendingTotal, pendingCount, rejectedCount, storeRows };
  }, [payments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.workspaceName.toLowerCase().includes(q) ||
        p.requestedByEmail.toLowerCase().includes(q) ||
        p.trxId.toLowerCase().includes(q) ||
        (p.senderNumber || "").toLowerCase().includes(q)
      );
    });
  }, [payments, statusFilter, search]);

  return (
    <div className="space-y-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900/80 p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">💰 মোট অনুমোদিত পেমেন্ট</p>
          <p className="text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
            ৳{stats.approvedTotal.toLocaleString("en-US")}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">{stats.approvedCount}টি সফল পেমেন্ট</p>
        </div>
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900/80 p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">⏳ অপেক্ষমাণ অনুরোধ</p>
          <p className="text-2xl font-extrabold font-mono text-amber-600 dark:text-amber-400 mt-1">
            {stats.pendingCount}টি · ৳{stats.pendingTotal.toLocaleString("en-US")}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">যাচাইয়ের অপেক্ষায়</p>
        </div>
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900/80 p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">✕ প্রত্যাখ্যাত</p>
          <p className="text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400 mt-1">
            {stats.rejectedCount}টি
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">কারণসহ ফেরত পাঠানো</p>
        </div>
      </div>

      {/* Who Paid How Much — Per-Store Payment Ledger */}
      {stats.storeRows.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              🧾 কে কে মোট কত টাকা পাঠিয়েছে (দোকানভিত্তিক তালিকা)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">দোকান / ইউজার</th>
                  <th className="px-4 py-2.5">মোট অনুমোদিত টাকা</th>
                  <th className="px-4 py-2.5">সফল পেমেন্ট</th>
                  <th className="px-4 py-2.5">অপেক্ষমাণ</th>
                  <th className="px-4 py-2.5">সর্বশেষ অনুরোধ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.storeRows.map((row) => (
                  <tr key={row.workspaceName}>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setSearch(row.workspaceName)}
                        className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer text-left"
                      >
                        {row.workspaceName}
                      </button>
                      <p className="text-[10px] font-mono text-slate-500">{row.email}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ৳{row.approvedTotal.toLocaleString("en-US")}
                    </td>
                    <td className="px-4 py-2.5">{row.approvedCount}টি</td>
                    <td className="px-4 py-2.5">
                      {row.pendingCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 font-bold text-[10px]">
                          {row.pendingCount} বাকি
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{fmtDate(row.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Payment Request List & Actions */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>💰 পেমেন্ট ও রিচার্জ অনুমোদন তালিকা</span>
              {stats.pendingCount > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950">
                  {stats.pendingCount} বাকি
                </span>
              )}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              নাম, ইমেইল, ফোন নম্বর বা TrxID লিখে আলাদা করে যে কারও পেমেন্ট দেখুন।
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            ↻ রিফ্রেশ
          </button>
        </div>

        {/* Search + Filter Tabs */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-950/40">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {([
              { id: "all", label: `সব (${payments.length})` },
              { id: "pending", label: `অপেক্ষমাণ (${stats.pendingCount})` },
              { id: "approved", label: `অনুমোদিত (${stats.approvedCount})` },
              { id: "rejected", label: `প্রত্যাখ্যাত (${stats.rejectedCount})` },
            ] as Array<{ id: StatusFilter; label: string }>).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  statusFilter === f.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="খুঁজুন: নাম / ইমেইল / TrxID / ফোন"
              className="w-56 sm:w-64 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="px-2 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2 rounded-xl text-xs font-medium border ${
              feedback.ok
                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
            }`}
          >
            {feedback.msg}
          </div>
        )}

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">লোড হচ্ছে…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            কোনো পেমেন্ট অনুরোধ পাওয়া যায়নি।
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {filtered.map((p) => (
              <div key={p.id} className="p-4 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{p.workspaceName}</span>
                    <span className="text-slate-500 dark:text-slate-400 ml-2 font-mono text-[11px]">{p.requestedByEmail}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold uppercase text-[10px]">
                      {p.planSlug === "wallet_topup" || p.planSlug === "token_topup" ? "💰 রিচার্জ" : p.planSlug} · ৳{Number(p.amountBdt).toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500">{fmtDate(p.createdAt)}</span>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        p.status === "approved"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : p.status === "pending"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "bg-red-500/15 text-red-700 dark:text-red-300"
                      }`}
                    >
                      {p.status === "approved" ? "অনুমোদিত" : p.status === "pending" ? "অপেক্ষমাণ" : "প্রত্যাখ্যাত"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 font-mono">
                    মাধ্যম: {p.paymentMethod.toUpperCase()} · নম্বর: {p.senderNumber || "—"} · TrxID: {p.trxId}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPreviewPayment(p)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                      p.receiptDataUrl
                        ? "bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {p.receiptDataUrl ? "🔍 রসিদ ও বিস্তারিত" : "📄 বিস্তারিত"}
                  </button>
                </div>

                {p.receiptDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewPayment(p)}
                    className="self-start rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-blue-500/40 cursor-pointer transition"
                    title="বড় করে রসিদ দেখতে ক্লিক করুন"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.receiptDataUrl}
                      alt={`Receipt ${p.trxId}`}
                      className="h-20 w-auto max-w-[200px] object-cover block"
                    />
                  </button>
                )}

                {p.adminNote && p.status !== "pending" && (
                  <p
                    className={`text-[11px] px-3 py-1.5 rounded-lg border ${
                      p.status === "rejected"
                        ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                        : "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    <strong>{p.status === "rejected" ? "বাতিলের কারণ:" : "অ্যাডমিন নোট:"}</strong> {p.adminNote}
                  </p>
                )}

                {p.status === "pending" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        "ধন্যবাদ! আপনার পেমেন্ট যাচাই করে চালু করা হয়েছে।",
                        "টাকা পাওয়া গেছে, কয়েন/প্ল্যান সক্রিয় হয়েছে — শুভকামনা!",
                        "TrxID মিলেনি, অনুগ্রহ করে সঠিক স্ক্রিনশট/TrxID দিন।",
                      ].map((tpl) => (
                        <button
                          key={tpl}
                          type="button"
                          onClick={() => setNotes((prev) => ({ ...prev, [p.id]: tpl }))}
                          className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[10px] text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          + {tpl.slice(0, 26)}…
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={2}
                      placeholder="মার্চেন্টের জন্য কাস্টম বার্তা / বাতিল করার কারণ লিখুন (অনুমোদনের আগে ইচ্ছামতো লিখুন, বাতিল করতে বাধ্যতামূলক — মার্চেন্টের বার্তা ইনবক্স ও পুশে যাবে)"
                      value={notes[p.id] ?? ""}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-200"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        placeholder={p.requestedTokens ? `কয়েন (${p.requestedTokens})` : "কত কয়েন দিবেন (ঐচ্ছিক)"}
                        value={tokenGrants[p.id] ?? ""}
                        onChange={(e) => setTokenGrants((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        className="w-44 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 text-xs font-mono text-slate-900 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void decide(p.id, "approved")}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {p.planSlug === "wallet_topup" || p.planSlug === "token_topup"
                          ? "✓ অনুমোদন, কয়েন যোগ ও AI চালু"
                          : "✓ অনুমোদন ও আপগ্রেড"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void decide(p.id, "rejected")}
                        className="px-3.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 dark:bg-red-950 dark:hover:bg-red-900 dark:border-red-700/60 dark:text-red-200 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        ✕ প্রত্যাখ্যান (কারণসহ মেসেজ)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Super Admin Receipt Preview + Quick Approve/Reject Modal */}
      {previewPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          onClick={() => setPreviewPayment(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  🧾 পেমেন্ট রসিদ যাচাই — {previewPayment.workspaceName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {previewPayment.requestedByEmail} · ৳{Number(previewPayment.amountBdt).toLocaleString("en-US")} · {previewPayment.paymentMethod.toUpperCase()} · TrxID: {previewPayment.trxId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPayment(null)}
                aria-label="বন্ধ করুন"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {previewPayment.receiptDataUrl ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewPayment.receiptDataUrl}
                  alt={`Receipt ${previewPayment.trxId}`}
                  className="max-h-[52vh] w-auto rounded-lg object-contain"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-6 text-center text-xs text-slate-500">
                মার্চেন্ট কোনো রসিদ/স্ক্রিনশট সংযুক্ত করেননি। TrxID ({previewPayment.trxId}) ও প্রেরকের নম্বর ({previewPayment.senderNumber || "—"}) মিলিয়ে যাচাই করুন।
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-[10px] text-slate-500">প্রেরকের নম্বর</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white">{previewPayment.senderNumber || "—"}</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-[10px] text-slate-500">সময়</p>
                <p className="font-semibold text-slate-900 dark:text-white">{fmtDate(previewPayment.createdAt)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
                <p className="text-[10px] text-slate-500">অবস্থা</p>
                <p className="font-bold uppercase text-slate-900 dark:text-white">{previewPayment.status}</p>
              </div>
            </div>

            {previewPayment.status === "pending" && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <textarea
                  rows={2}
                  placeholder="মার্চেন্টের জন্য নোট / বাতিল করার কারণ (বাতিল করতে কারণ বাধ্যতামূলক)"
                  value={notes[previewPayment.id] ?? ""}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [previewPayment.id]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-200"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <input
                    type="number"
                    min={0}
                    placeholder={previewPayment.requestedTokens ? `কয়েন (${previewPayment.requestedTokens})` : "কয়েন (ঐচ্ছিক)"}
                    value={tokenGrants[previewPayment.id] ?? ""}
                    onChange={(e) => setTokenGrants((prev) => ({ ...prev, [previewPayment.id]: e.target.value }))}
                    className="w-36 px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 text-xs font-mono text-slate-900 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    disabled={busyId === previewPayment.id}
                    onClick={() => void decide(previewPayment.id, "approved")}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    ✓ অনুমোদন ও চালু
                  </button>
                  <button
                    type="button"
                    disabled={busyId === previewPayment.id}
                    onClick={() => void decide(previewPayment.id, "rejected")}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    ✕ প্রত্যাখ্যান
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
