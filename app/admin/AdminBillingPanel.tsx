"use client";

import { useState, useEffect, useCallback } from "react";

interface AdminPayment {
  id: string;
  workspaceName: string;
  requestedByEmail: string;
  planSlug: string;
  amountBdt: string;
  paymentMethod: string;
  senderNumber: string | null;
  trxId: string;
  status: string;
  adminNote: string | null;
  createdAt: string;
}

export default function AdminBillingPanel() {
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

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
    setBusyId(paymentId);
    try {
      const res = await fetch("/api/admin/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId,
          decision,
          adminNote: notes[paymentId]?.trim() || undefined,
        }),
      });
      if (res.ok) await load();
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = payments.filter((p) => p.status === "pending").length;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden shadow-xs">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span>সাবস্ক্রিপশন ও পেমেন্ট অনুমোদন (Billing Queue)</span>
            {pendingCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950">
                {pendingCount} বাকি
              </span>
            )}
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            মার্চেন্টদের bKash / Nagad / Bank / Stripe আপগ্রেড পেমেন্ট যাচাই করে অনুমোদন দিলে প্ল্যান স্বয়ংক্রিয়ভাবে চালু হবে।
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
        >
          রিফ্রেশ
        </button>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">লোড হচ্ছে…</div>
      ) : payments.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">এখনো কোনো পেমেন্ট অনুরোধ আসেনি।</div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {payments.map((p) => (
            <div key={p.id} className="p-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{p.workspaceName}</span>
                  <span className="text-slate-500 dark:text-slate-400 ml-2 font-mono text-[11px]">{p.requestedByEmail}</span>
                  <span className="ml-2 px-2 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold uppercase text-[10px]">
                    {p.planSlug === "wallet_topup" ? "💰 ওয়ালেট রিচার্জ" : p.planSlug} · ৳{Number(p.amountBdt).toLocaleString("en-US")}
                  </span>
                </div>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                    p.status === "approved"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : p.status === "pending"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "bg-red-500/15 text-red-700 dark:text-red-300"
                  }`}
                >
                  {p.status}
                </span>
              </div>
              <p className="text-[11px] text-slate-700 dark:text-slate-300 font-mono">
                মাধ্যম: {p.paymentMethod.toUpperCase()} · নম্বর: {p.senderNumber || "—"} · TrxID: {p.trxId}
              </p>

              {p.status === "pending" && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="নোট (ঐচ্ছিক)"
                    value={notes[p.id] ?? ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void decide(p.id, "approved")}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {p.planSlug === "wallet_topup" ? "অনুমোদন ও ব্যালেন্স যোগ" : "অনুমোদন ও আপগ্রেড"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void decide(p.id, "rejected")}
                    className="px-3.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 dark:bg-red-950 dark:hover:bg-red-900 dark:border-red-700/60 dark:text-red-200 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    প্রত্যাখ্যান
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
