"use client";

import { useState } from "react";

interface CouponRow {
  id: string;
  code: string;
  discountType: string;
  discountValue: string;
  minOrderAmount: string | null;
  maxDiscountAmount: string | null;
  expiryDate: string | null;
  usageLimit: number | null;
  usageCount: number;
  isActive: boolean;
}

export default function CouponsManagerCard() {
  const [open, setOpen] = useState(false);
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed" | "free_delivery">("percentage");
  const [discountValue, setDiscountValue] = useState("10");
  const [minOrderAmount, setMinOrderAmount] = useState("0");
  const [usageLimit, setUsageLimit] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [msg, setMsg] = useState("");

  const loadCoupons = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coupons");
      const data = await res.json();
      if (res.ok) setCoupons(data.coupons || []);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && coupons.length === 0) void loadCoupons();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/coupons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        discountType,
        discountValue: discountType === "free_delivery" ? 0 : Number(discountValue),
        minOrderAmount: Number(minOrderAmount || 0),
        usageLimit: usageLimit ? Number(usageLimit) : null,
        expiryDate: expiryDate || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "কুপন তৈরি হয়নি।");
      return;
    }
    setCode("");
    setUsageLimit("");
    setExpiryDate("");
    setMsg("কুপন সফলভাবে তৈরি হয়েছে!");
    await loadCoupons();
  };

  const toggleActive = async (c: CouponRow) => {
    const res = await fetch("/api/coupons", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, isActive: !c.isActive }),
    });
    if (res.ok) await loadCoupons();
  };

  const handleDelete = async (id: string) => {
    if (!confirm("কুপনটি মুছে ফেলবেন?")) return;
    const res = await fetch(`/api/coupons?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) await loadCoupons();
  };

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
      <button
        type="button"
        onClick={handleToggleOpen}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer"
      >
        <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
          <span>🎟️</span>
          <span>কুপন ও ডিসকাউন্ট ম্যানেজার (%, Fixed, Free Delivery)</span>
        </span>
        <span className="text-xs text-neutral-500">{open ? "বন্ধ করুন ▲" : "খুলুন ▼"}</span>
      </button>

      {open && (
        <div className="border-t border-neutral-100 dark:border-neutral-800 p-4 space-y-4 text-xs">
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 items-end">
            <div className="lg:col-span-1">
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">কোড *</label>
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="EID10"
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2 font-mono uppercase"
              />
            </div>
            <div className="lg:col-span-1">
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">ধরন</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed" | "free_delivery")}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              >
                <option value="percentage">শতাংশ (%)</option>
                <option value="fixed">ফিক্সড (৳)</option>
                <option value="free_delivery">ফ্রি ডেলিভারি</option>
              </select>
            </div>
            <div className="lg:col-span-1">
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">ছাড়ের মান</label>
              <input
                type="number"
                min={0}
                disabled={discountType === "free_delivery"}
                value={discountType === "free_delivery" ? "0" : discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2 font-mono disabled:opacity-50"
              />
            </div>
            <div className="lg:col-span-1">
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">ন্যূনতম অর্ডার (৳)</label>
              <input
                type="number"
                min={0}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2 font-mono"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">ব্যবহার সীমা / মেয়াদ</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  placeholder="লিমিট"
                  value={usageLimit}
                  onChange={(e) => setUsageLimit(e.target.value)}
                  className="w-24 shrink-0 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2 font-mono"
                />
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="flex-1 min-w-[140px] rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer lg:col-span-1"
            >
              + যোগ করুন
            </button>
          </form>

          {msg && <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">{msg}</p>}

          {loading ? (
            <p className="text-neutral-400">লোড হচ্ছে…</p>
          ) : coupons.length === 0 ? (
            <p className="text-neutral-400">এখনো কোনো কুপন তৈরি করা হয়নি।</p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {coupons.map((c) => (
                <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                      {c.code}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-300">
                      {c.discountType === "free_delivery"
                        ? "ফ্রি ডেলিভারি"
                        : c.discountType === "percentage"
                        ? `${c.discountValue}% ছাড়`
                        : `৳${c.discountValue} ছাড়`}
                    </span>
                    <span className="text-[11px] text-neutral-400">
                      (ব্যবহার: {c.usageCount}{c.usageLimit ? `/${c.usageLimit}` : ""})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleActive(c)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        c.isActive
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                          : "bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                      }`}
                    >
                      {c.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="px-2 py-1 rounded-lg text-[11px] bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 cursor-pointer"
                    >
                      মুছুন
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
