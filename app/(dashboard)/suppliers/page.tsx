"use client";

import { useCallback, useEffect, useState } from "react";

interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
}

interface LowStockRow {
  id: string;
  name: string;
  stockQuantity: number;
}

interface AlertRow {
  id: string;
  productName: string;
  currentStock: number;
  suggestedQty: number;
  status: string;
}

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [lowStock, setLowStock] = useState<LowStockRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/suppliers");
    if (!res.ok) return;
    const data = await res.json();
    setSuppliers(data.suppliers || []);
    setLowStock(data.lowStockProducts || []);
    setAlerts(data.alerts || []);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const addSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone, address }),
    });
    if (res.ok) {
      setName("");
      setPhone("");
      setAddress("");
      await load();
    }
  };

  const createRestock = async (p: LowStockRow) => {
    const res = await fetch("/api/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "restock_alert",
        productId: p.id,
        productName: p.name,
        currentStock: p.stockQuantity,
        suggestedQty: 25,
      }),
    });
    if (res.ok) await load();
  };

  const updateAlert = async (id: string, status: string) => {
    const res = await fetch("/api/suppliers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) await load();
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">🏭 সাপ্লায়ার ও লো-স্টক রিস্টক অ্যালার্ট</h1>
        <p className="text-xs text-neutral-500 mt-1">স্টক শেষ হওয়ার আগেই সাপ্লায়ারের জন্য রিস্টক লিস্ট তৈরি ও ট্র্যাক করুন।</p>
      </div>

      <form onSubmit={addSupplier} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="সাপ্লায়ারের নাম" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="ফোন নম্বর" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="ঠিকানা" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <button type="submit" className="rounded-xl bg-blue-600 text-white font-bold px-4 py-2 cursor-pointer">+ সাপ্লায়ার যোগ</button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
          <h2 className="font-bold text-sm">⚠️ লো-স্টক পণ্য (≤১০ পিস)</h2>
          {lowStock.length === 0 ? (
            <p className="text-neutral-400">সব পণ্যের স্টক পর্যাপ্ত।</p>
          ) : (
            lowStock.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-1.5 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
                <span>{p.name} (<b className="text-rose-600">{p.stockQuantity}</b> বাকি)</span>
                <button onClick={() => createRestock(p)} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer">রিস্টক PO</button>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
          <h2 className="font-bold text-sm">📋 সাপ্লায়ার তালিকা ({suppliers.length})</h2>
          {suppliers.length === 0 ? (
            <p className="text-neutral-400">এখনো কোনো সাপ্লায়ার নেই।</p>
          ) : (
            suppliers.map((s) => (
              <div key={s.id} className="py-1.5 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
                <p className="font-bold">{s.name}</p>
                <p className="text-neutral-500">{s.phone || "—"} • {s.address || "—"}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2 text-xs">
        <h2 className="font-bold text-sm">রিস্টক অর্ডার তালিকা ({alerts.length})</h2>
        {alerts.length === 0 ? (
          <p className="text-neutral-400">কোনো রিস্টক অর্ডার নেই।</p>
        ) : (
          alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
              <span><b>{a.productName}</b> • বাকি: {a.currentStock} • অর্ডার সাজেশন: {a.suggestedQty} পিস</span>
              <div className="flex gap-1.5">
                {["open", "ordered", "received"].map((st) => (
                  <button
                    key={st}
                    onClick={() => updateAlert(a.id, st)}
                    className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${a.status === st ? "bg-emerald-600 text-white" : "bg-neutral-100 dark:bg-neutral-800"}`}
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
  );
}
