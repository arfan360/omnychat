"use client";

import { useCallback, useEffect, useState } from "react";

interface BookingRow {
  id: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  bookingAt: string;
  advanceAmountBdt: string;
  trxId: string | null;
  status: string;
}

export default function BookingsPage() {
  const [rows, setRows] = useState<BookingRow[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [bookingAt, setBookingAt] = useState("");
  const [advanceAmountBdt, setAdvanceAmountBdt] = useState("0");
  const [trxId, setTrxId] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/bookings");
    if (res.ok) setRows(((await res.json()).bookings || []) as BookingRow[]);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const addBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName,
        customerPhone,
        serviceName,
        bookingAt,
        advanceAmountBdt: Number(advanceAmountBdt || 0),
        trxId: trxId || undefined,
      }),
    });
    if (res.ok) {
      setCustomerName("");
      setCustomerPhone("");
      setServiceName("");
      setBookingAt("");
      setTrxId("");
      await load();
    }
  };

  const updateStatus = async (id: string, status: string) => {
    const res = await fetch("/api/bookings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) await load();
  };

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">📅 সার্ভিস বিজনেস ও অ্যাপয়েন্টমেন্ট বুকিং</h1>
        <p className="text-xs text-neutral-500 mt-1">ক্লিনিক, কোচিং বা টেইলার্সের বুকিং, অগ্রিম TrxID ও স্ট্যাটাস ম্যানেজ করুন।</p>
      </div>

      <form onSubmit={addBooking} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="গ্রাহকের নাম" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <input required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="ফোন নম্বর" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
        <input required value={serviceName} onChange={(e) => setServiceName(e.target.value)} placeholder="সার্ভিসের নাম" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <input required type="datetime-local" value={bookingAt} onChange={(e) => setBookingAt(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <input type="number" min={0} value={advanceAmountBdt} onChange={(e) => setAdvanceAmountBdt(e.target.value)} placeholder="অগ্রিম (৳)" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
        <div className="flex gap-2">
          <input value={trxId} onChange={(e) => setTrxId(e.target.value)} placeholder="TrxID (ঐচ্ছিক)" className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
          <button type="submit" className="rounded-xl bg-blue-600 text-white font-bold px-4 cursor-pointer">বুক</button>
        </div>
      </form>

      <div className="space-y-2 text-xs">
        {rows.length === 0 ? (
          <p className="text-neutral-400">এখনো কোনো বুকিং নেই।</p>
        ) : (
          rows.map((b) => (
            <div key={b.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold">{b.customerName} • {b.serviceName}</p>
                <p className="text-neutral-500 mt-0.5">
                  {b.customerPhone} • {new Date(b.bookingAt).toLocaleString("bn-BD")} • অগ্রিম: ৳{b.advanceAmountBdt} {b.trxId ? `(TrxID: ${b.trxId})` : ""}
                </p>
              </div>
              <div className="flex gap-1.5">
                {["pending", "confirmed", "completed", "cancelled"].map((st) => (
                  <button key={st} onClick={() => updateStatus(b.id, st)} className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${b.status === st ? "bg-emerald-600 text-white" : "bg-neutral-100 dark:bg-neutral-800"}`}>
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
