"use client";

import { useCallback, useEffect, useState } from "react";

interface ResellerRow {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  commissionPercent: string;
  totalEarnedBdt: string;
  totalPaidBdt: string;
  status: string;
}

interface EscrowRow {
  id: string;
  resellerId: string;
  orderNumber: string | null;
  orderAmountBdt: string;
  commissionPercent: string;
  commissionAmountBdt: string;
  escrowStatus: string;
  payoutReference: string | null;
  note: string | null;
  createdAt: string;
}

interface OrderOpt {
  id: string;
  orderNumber: string;
  customerName: string;
  totalAmount: string;
  status: string;
}

export default function ResellersPage() {
  const [tab, setTab] = useState<"resellers" | "escrow">("resellers");
  const [rows, setRows] = useState<ResellerRow[]>([]);
  const [escrow, setEscrow] = useState<EscrowRow[]>([]);
  const [totals, setTotals] = useState({ held: 0, released: 0, settled: 0, reversed: 0 });
  const [orders, setOrders] = useState<OrderOpt[]>([]);
  const [toast, setToast] = useState("");

  // Add reseller form
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [commissionPercent, setCommissionPercent] = useState("10");

  // Hold escrow form
  const [selResellerId, setSelResellerId] = useState("");
  const [selOrderId, setSelOrderId] = useState("");

  const load = useCallback(async () => {
    const [rRes, eRes] = await Promise.all([
      fetch("/api/resellers"),
      fetch("/api/resellers/escrow"),
    ]);
    if (rRes.ok) {
      const d = await rRes.json();
      setRows((d.resellers || []) as ResellerRow[]);
    }
    if (eRes.ok) {
      const ed = await eRes.json();
      setEscrow((ed.ledger || []) as EscrowRow[]);
      setTotals(ed.totals || { held: 0, released: 0, settled: 0, reversed: 0 });
      setOrders((ed.eligibleOrders || []) as OrderOpt[]);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const addReseller = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/resellers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone, commissionPercent: Number(commissionPercent) }),
    });
    if (res.ok) {
      setName("");
      setPhone("");
      setToast("✅ রিসেলার যোগ হয়েছে!");
      await load();
    }
  };

  const toggleStatus = async (r: ResellerRow) => {
    const res = await fetch("/api/resellers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: r.id, status: r.status === "active" ? "suspended" : "active" }),
    });
    if (res.ok) await load();
  };

  const holdEscrow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selResellerId || !selOrderId) return;
    setToast("");
    const res = await fetch("/api/resellers/escrow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resellerId: selResellerId, orderId: selOrderId }),
    });
    const d = await res.json();
    if (res.ok) {
      setToast("✅ কমিশন এসক্রোতে হোল্ড করা হয়েছে!");
      await load();
    } else {
      setToast(d.error || "এসক্রো এন্ট্রি ব্যর্থ হয়েছে।");
    }
  };

  const transition = async (escrowId: string, action: "release" | "reverse" | "settle") => {
    let payoutReference: string | undefined;
    if (action === "settle") {
      const ref = window.prompt("পে-আউট রেফারেন্স / bKash TrxID লিখুন:");
      if (!ref?.trim()) return;
      payoutReference = ref.trim();
    }
    const res = await fetch("/api/resellers/escrow", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ escrowId, action, payoutReference }),
    });
    const d = await res.json();
    if (res.ok) {
      setToast(
        action === "release"
          ? "✅ কমিশন রিলিজ হয়েছে (মোট আয়ে যোগ)!"
          : action === "reverse"
          ? "↩️ কমিশন রিভার্স করা হয়েছে।"
          : "💸 পে-আউট সেটেলমেন্ট সম্পন্ন হয়েছে!"
      );
      await load();
    } else {
      setToast(d.error || "আপডেট হয়নি।");
    }
  };

  const getResellerName = (id: string) => rows.find((r) => r.id === id)?.name || "Reseller";

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">🤝 B2B রিসেলার, এসক্রো ও কমিশন সেটেলমেন্ট</h1>
        <p className="text-xs text-neutral-500 mt-1">
          অর্ডার কমিশন হোল্ড (Escrow) → ডেলিভারি সফল হলে রিলিজ → রিটার্নে রিভার্স → পে-আউট সেটেলমেন্ট (সিঙ্গেল DB ট্রানজ্যাকশন)।
        </p>
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-3 py-2 text-xs font-semibold">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
          <span className="text-neutral-500 block">এসক্রো হোল্ড (Held)</span>
          <b className="text-lg text-amber-600">৳{totals.held.toFixed(0)}</b>
        </div>
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
          <span className="text-neutral-500 block">রিলিজড / প্রাপ্য</span>
          <b className="text-lg text-blue-600">৳{totals.released.toFixed(0)}</b>
        </div>
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
          <span className="text-neutral-500 block">পরিশোধিত (Settled)</span>
          <b className="text-lg text-emerald-600">৳{totals.settled.toFixed(0)}</b>
        </div>
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
          <span className="text-neutral-500 block">রিভার্সড (Returned)</span>
          <b className="text-lg text-rose-600">৳{totals.reversed.toFixed(0)}</b>
        </div>
      </div>

      <div className="flex gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 text-xs font-bold">
        <button
          onClick={() => setTab("resellers")}
          className={`px-3 py-1.5 rounded-xl cursor-pointer ${tab === "resellers" ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900" : "bg-neutral-100 dark:bg-neutral-800"}`}
        >
          রিসেলার তালিকা ({rows.length})
        </button>
        <button
          onClick={() => setTab("escrow")}
          className={`px-3 py-1.5 rounded-xl cursor-pointer ${tab === "escrow" ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900" : "bg-neutral-100 dark:bg-neutral-800"}`}
        >
          এসক্রো ও কমিশন লেজার ({escrow.length})
        </button>
      </div>

      {tab === "resellers" && (
        <div className="space-y-4">
          <form onSubmit={addReseller} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="রিসেলারের নাম" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
            <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="ফোন নম্বর" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
            <input type="number" min={0} max={80} value={commissionPercent} onChange={(e) => setCommissionPercent(e.target.value)} placeholder="কমিশন %" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
            <button type="submit" className="rounded-xl bg-blue-600 text-white font-bold px-4 py-2 cursor-pointer">+ রিসেলার যোগ</button>
          </form>

          <div className="space-y-2 text-xs">
            {rows.length === 0 ? (
              <p className="text-neutral-400">এখনো কোনো রিসেলার যোগ করা হয়নি।</p>
            ) : (
              rows.map((r) => (
                <div key={r.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm">{r.name} <span className="text-xs font-mono text-neutral-500">({r.phone})</span></p>
                    <p className="text-neutral-500 mt-0.5">কমিশন: {r.commissionPercent}% • মোট আয়: ৳{r.totalEarnedBdt} • পরিশোধিত: ৳{r.totalPaidBdt}</p>
                  </div>
                  <button onClick={() => toggleStatus(r)} className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${r.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                    {r.status}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "escrow" && (
        <div className="space-y-4 text-xs">
          <form onSubmit={holdEscrow} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select required value={selResellerId} onChange={(e) => setSelResellerId(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
              <option value="">রিসেলার নির্বাচন করুন</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>{r.name} ({r.commissionPercent}%)</option>
              ))}
            </select>
            <select required value={selOrderId} onChange={(e) => setSelOrderId(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
              <option value="">অর্ডার নির্বাচন করুন</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>#{o.orderNumber} — {o.customerName} (৳{o.totalAmount})</option>
              ))}
            </select>
            <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold px-4 py-2 cursor-pointer">
              🔒 এসক্রোতে হোল্ড করুন
            </button>
          </form>

          <div className="space-y-2">
            {escrow.length === 0 ? (
              <p className="text-neutral-400">কোনো এসক্রো এন্ট্রি নেই।</p>
            ) : (
              escrow.map((row) => (
                <div key={row.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold">
                      {getResellerName(row.resellerId)} • #{row.orderNumber || "—"} • কমিশন: <span className="text-emerald-600">৳{row.commissionAmountBdt}</span> ({row.commissionPercent}%)
                    </p>
                    <p className="text-neutral-500 mt-0.5">
                      স্ট্যাটাস: <b className="uppercase">{row.escrowStatus}</b>
                      {row.payoutReference ? ` • Ref: ${row.payoutReference}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {row.escrowStatus === "held" && (
                      <>
                        <button onClick={() => transition(row.id, "release")} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">Release</button>
                        <button onClick={() => transition(row.id, "reverse")} className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 font-semibold cursor-pointer">Reverse</button>
                      </>
                    )}
                    {row.escrowStatus === "released" && (
                      <button onClick={() => transition(row.id, "settle")} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">💸 Settle Payout</button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
