"use client";

import { useCallback, useEffect, useState } from "react";

interface Ticket {
  id: string;
  subject: string;
  reason: string | null;
  status: string;
  priority: string;
  agingHours: number;
  createdAt: string;
}

interface ReturnReq {
  id: string;
  orderId: string;
  requestType: string;
  reason: string;
  requestedSize: string | null;
  status: string;
  createdAt: string;
}

interface ReviewRow {
  id: string;
  customerName: string | null;
  rating: number;
  comment: string | null;
  isVerified: boolean;
  isApproved: boolean;
  rewardPointsAwarded: number;
}

export default function TicketsPage() {
  const [tab, setTab] = useState<"tickets" | "returns" | "reviews">("tickets");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [returns, setReturns] = useState<ReturnReq[]>([]);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [subject, setSubject] = useState("");
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");

  const loadAll = useCallback(async () => {
    const [tRes, rRes, vRes] = await Promise.all([
      fetch("/api/tickets"),
      fetch("/api/returns"),
      fetch("/api/reviews"),
    ]);
    if (tRes.ok) setTickets(((await tRes.json()).tickets || []) as Ticket[]);
    if (rRes.ok) setReturns(((await rRes.json()).returns || []) as ReturnReq[]);
    if (vRes.ok) setReviews(((await vRes.json()).reviews || []) as ReviewRow[]);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, reason, priority }),
    });
    if (res.ok) {
      setSubject("");
      setReason("");
      await loadAll();
    }
  };

  const updateTicketStatus = async (id: string, status: string) => {
    const res = await fetch("/api/tickets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) await loadAll();
  };

  const updateReturnStatus = async (id: string, status: string) => {
    const res = await fetch("/api/returns", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) await loadAll();
  };

  const approveReview = async (id: string, isApproved: boolean) => {
    const res = await fetch("/api/reviews", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isApproved, rewardPoints: 50 }),
    });
    if (res.ok) await loadAll();
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          🎫 সাপোর্ট টিকিট, রিটার্ন ও ফটো রিভিউ
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          অভিযোগ, এক্সচেঞ্জ/রিফান্ড রিকোয়েস্ট এবং ভেরিফায়েড রিভিউ + লয়্যালটি পয়েন্ট ম্যানেজ করুন।
        </p>
      </div>

      <div className="flex gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 text-xs font-bold">
        {[
          { id: "tickets", label: `টিকিট (${tickets.length})` },
          { id: "returns", label: `রিটার্ন / এক্সচেঞ্জ (${returns.length})` },
          { id: "reviews", label: `রিভিউ ও পয়েন্ট (${reviews.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as "tickets" | "returns" | "reviews")}
            className={`px-3 py-1.5 rounded-xl cursor-pointer ${
              tab === t.id
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "tickets" && (
        <div className="space-y-4">
          <form onSubmit={createTicket} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="টিকিটের বিষয়" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="বিস্তারিত কারণ" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
            <select value={priority} onChange={(e) => setPriority(e.target.value as "low" | "normal" | "high" | "urgent")} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <button type="submit" className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 cursor-pointer">+ টিকিট খুলুন</button>
          </form>

          <div className="space-y-2">
            {tickets.length === 0 ? (
              <p className="text-xs text-neutral-400">কোনো টিকিট নেই।</p>
            ) : (
              tickets.map((tk) => (
                <div key={tk.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-neutral-900 dark:text-neutral-100">{tk.subject}</p>
                    <p className="text-neutral-500 mt-0.5">{tk.reason || "—"} • বয়স: {tk.agingHours} ঘণ্টা • Priority: {tk.priority}</p>
                  </div>
                  <div className="flex gap-1.5">
                    {["open", "in_progress", "resolved"].map((st) => (
                      <button
                        key={st}
                        onClick={() => updateTicketStatus(tk.id, st)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                          tk.status === st ? "bg-emerald-600 text-white" : "bg-neutral-100 dark:bg-neutral-800"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "returns" && (
        <div className="space-y-2">
          {returns.length === 0 ? (
            <p className="text-xs text-neutral-400">এখনো কোনো রিটার্ন বা এক্সচেঞ্জ রিকোয়েস্ট আসেনি।</p>
          ) : (
            returns.map((rt) => (
              <div key={rt.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold uppercase">{rt.requestType} {rt.requestedSize ? `• সাইজ: ${rt.requestedSize}` : ""}</p>
                  <p className="text-neutral-500 mt-0.5">{rt.reason}</p>
                </div>
                <div className="flex gap-1.5">
                  {["pending", "approved", "rejected", "completed"].map((st) => (
                    <button
                      key={st}
                      onClick={() => updateReturnStatus(rt.id, st)}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                        rt.status === st ? "bg-blue-600 text-white" : "bg-neutral-100 dark:bg-neutral-800"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-2">
          {reviews.length === 0 ? (
            <p className="text-xs text-neutral-400">এখনো কোনো রিভিউ নেই।</p>
          ) : (
            reviews.map((rv) => (
              <div key={rv.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold">
                    {rv.customerName || "Customer"} • {"⭐".repeat(rv.rating)} {rv.isVerified && <span className="text-emerald-600">(Verified)</span>}
                  </p>
                  <p className="text-neutral-500 mt-0.5">{rv.comment || "—"} • পয়েন্ট: {rv.rewardPointsAwarded}</p>
                </div>
                <button
                  onClick={() => approveReview(rv.id, !rv.isApproved)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    rv.isApproved ? "bg-emerald-100 text-emerald-700" : "bg-blue-600 text-white"
                  }`}
                >
                  {rv.isApproved ? "Approved ✓" : "Approve (+50 pts)"}
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
