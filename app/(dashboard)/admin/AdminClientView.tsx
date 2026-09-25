"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

export interface StoreItem {
  id: string;
  name: string;
  slug: string;
  status: "active" | "pending" | "suspended" | string;
  plan: string;
  businessType: string;
  createdAt: string;
  ownerEmail: string | null;
  metrics: {
    members: number;
    channels: number;
    conversations: number;
    messages: number;
    calls: number;
  };
}

interface Props {
  currentAdminEmail: string;
}

export default function AdminClientView({ currentAdminEmail }: Props) {
  const router = useRouter();
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [tabFilter, setTabFilter] = useState<"all" | "pending" | "active" | "suspended">("all");
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create Store Form State
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreEmail, setNewStoreEmail] = useState("");
  const [newStorePassword, setNewStorePassword] = useState("");
  const [newStorePlan, setNewStorePlan] = useState<"free" | "pro" | "enterprise">("pro");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdSuccess, setCreatedSuccess] = useState<string | null>(null);

  const [fetchError, setFetchError] = useState<string | null>(null);

  // Fetch all stores
  const fetchStores = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/admin/workspaces");
      if (res.ok) {
        const data = await res.json();
        setStores(data.stores || []);
      } else {
        const data = await res.json().catch(() => ({}));
        setFetchError(data.error || `সার্ভার রেসপন্স ত্রুটি: ${res.status}`);
      }
    } catch (e) {
      console.error("Failed to fetch stores:", e);
      setFetchError("নেটওয়ার্ক সমস্যার কারণে দোকান তালিকা লোড করা যায়নি।");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchStores();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Update status (Approve, Suspend, Activate)
  const handleUpdateStatus = async (workspaceId: string, action: "approve" | "suspend" | "activate", name: string) => {
    const actionBangla = action === "approve" ? "অনুমোদন" : action === "suspend" ? "স্থগিত" : "পুনরায় সক্রিয়";
    if (!confirm(`আপনি কি "${name}" দোকানটি ${actionBangla} করতে চান?`)) return;

    try {
      const res = await fetch("/api/admin/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, action }),
      });
      if (res.ok) {
        fetchStores();
      } else {
        alert("স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।");
    }
  };

  // Delete store
  const handleDeleteStore = async (workspaceId: string, name: string) => {
    if (!confirm(`⚠️ সতর্কবার্তা: আপনি কি নিশ্চিত যে "${name}" দোকান এবং এর সকল ডেটা চিরতরে মুছে ফেলতে চান?`)) return;

    try {
      const res = await fetch(`/api/admin/workspaces?workspaceId=${workspaceId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        fetchStores();
      } else {
        alert("দোকানটি ডিলিট করা যায়নি।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।");
    }
  };

  // Switch to store view
  const handleSwitchStore = (workspaceId: string) => {
    document.cookie = `omnichat_active_workspace=${workspaceId}; path=/; max-age=2592000`;
    router.push("/dashboard");
    router.refresh();
  };

  // Create new store submit
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreatedSuccess(null);

    if (!newStoreName.trim() || !newStoreEmail.trim() || !newStorePassword.trim()) {
      setCreateError("দয়া করে সকল তথ্য সঠিকভাবে পূরণ করুন।");
      return;
    }

    try {
      const res = await fetch("/api/admin/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: newStoreName.trim(),
          email: newStoreEmail.trim(),
          password: newStorePassword.trim(),
          plan: newStorePlan,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setCreatedSuccess(`✅ "${newStoreName}" দোকানটি সফলভাবে তৈরি ও সক্রিয় করা হয়েছে!`);
        setNewStoreName("");
        setNewStoreEmail("");
        setNewStorePassword("");
        fetchStores();
      } else {
        setCreateError(data.error || "দোকান তৈরি করতে সমস্যা হয়েছে।");
      }
    } catch {
      setCreateError("সার্ভার ত্রুটি। আবার চেষ্টা করুন।");
    }
  };

  // Derived filtered stores
  const filteredStores = stores.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      (s.ownerEmail && s.ownerEmail.toLowerCase().includes(search.toLowerCase())) ||
      s.slug.toLowerCase().includes(search.toLowerCase());

    if (!matchesSearch) return false;
    if (tabFilter === "all") return true;
    return s.status === tabFilter;
  });

  const totalCount = stores.length;
  const pendingCount = stores.filter((s) => s.status === "pending").length;
  const activeCount = stores.filter((s) => s.status === "active").length;
  const suspendedCount = stores.filter((s) => s.status === "suspended").length;
  const totalCalls = stores.reduce((sum, store) => sum + store.metrics.calls, 0);
  const totalMessages = stores.reduce((sum, store) => sum + store.metrics.messages, 0);

  return (
    <div className="space-y-6">
      {/* ──────────────────────────────────────────────────────────────────────────
          1. HEADER & METRICS
      ────────────────────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-2xl">👑</span>
            <h1 className="text-2xl font-extrabold text-neutral-900 dark:text-neutral-100 tracking-tight">
              সুপার এডমিন কন্ট্রোল সেন্টার
            </h1>
            <span className="text-xs bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 font-bold px-2 py-0.5 rounded-full border border-purple-300 dark:border-purple-800">
              Master Admin
            </span>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            সকল ক্লায়েন্ট শপ ম্যানেজমেন্ট, অনুমোদন ব্যবস্থা ও ডেটা সুরক্ষা নিয়ন্ত্রণ করুন ({currentAdminEmail})
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateModal(true);
            setCreateError(null);
            setCreatedSuccess(null);
          }}
          className="px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-100 text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer self-start sm:self-auto"
        >
          <span>➕</span>
          <span>নতুন দোকান যোগ করুন (Add Store)</span>
        </button>
      </div>

      {fetchError && (
        <div className="p-4 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
          <div>
            <div className="font-bold flex items-center gap-1.5 text-sm">
              <span>⚠️</span>
              <span>দোকান ডেটা লোড করতে সমস্যা হয়েছে</span>
            </div>
            <p className="mt-1 text-xs opacity-90">{fetchError}</p>
            <p className="mt-0.5 text-[11px] opacity-75">
              অনুমোদিত সুপার এডমিন ইমেইল ও superadmin.com ডোমেন নিশ্চিত করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={fetchStores}
            className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer self-end sm:self-auto"
          >
            আবার চেষ্টা করুন (Retry)
          </button>
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
          <span className="text-xs text-neutral-500 dark:text-neutral-400 block font-medium">মোট দোকান</span>
          <span className="text-2xl font-black text-neutral-900 dark:text-neutral-100 mt-1 block">
            {totalCount}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
          <span className="text-xs text-blue-600 dark:text-blue-400 font-bold">মোট কল</span>
          <span className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1 block">{totalCalls}</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
          <span className="text-xs text-violet-600 dark:text-violet-400 font-bold">মোট মেসেজ</span>
          <span className="text-2xl font-black text-violet-600 dark:text-violet-400 mt-1 block">{totalMessages}</span>
        </div>

        <div className={`p-4 rounded-2xl border shadow-2xs ${
          pendingCount > 0
            ? "bg-amber-50/70 border-amber-300 dark:bg-amber-950/30 dark:border-amber-800"
            : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800"
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs text-amber-700 dark:text-amber-400 font-bold">অনুমোদন বাকি</span>
            {pendingCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
            )}
          </div>
          <span className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 block">
            {pendingCount}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-bold">সক্রিয় দোকান</span>
          <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
            {activeCount}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
          <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">স্থগিত দোকান</span>
          <span className="text-2xl font-black text-neutral-500 dark:text-neutral-400 mt-1 block">
            {suspendedCount}
          </span>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
          2. FILTERS & SEARCH
      ────────────────────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
          <button
            type="button"
            onClick={() => setTabFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              tabFilter === "all"
                ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900"
            }`}
          >
            সকল ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setTabFilter("pending")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
              tabFilter === "pending"
                ? "bg-white dark:bg-neutral-900 text-amber-600 dark:text-amber-400 shadow-xs font-bold"
                : "text-neutral-600 dark:text-neutral-400 hover:text-amber-600"
            }`}
          >
            <span>⏳ অনুমোদন বাকি</span>
            {pendingCount > 0 && (
              <span className="bg-amber-500 text-white text-[10px] px-1.5 py-0.2 rounded-full">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTabFilter("active")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              tabFilter === "active"
                ? "bg-white dark:bg-neutral-900 text-emerald-600 dark:text-emerald-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-emerald-600"
            }`}
          >
            সক্রিয় ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setTabFilter("suspended")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              tabFilter === "suspended"
                ? "bg-white dark:bg-neutral-900 text-red-600 dark:text-red-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-red-600"
            }`}
          >
            স্থগিত ({suspendedCount})
          </button>
        </div>

        {/* Search */}
        <input
          type="text"
          placeholder="দোকানের নাম বা ইমেইল দিয়ে খুঁজুন..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3.5 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-full sm:w-64"
        />
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
          3. STORES LIST TABLE
      ────────────────────────────────────────────────────────────────────────── */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 uppercase tracking-wider font-semibold">
                <th className="py-3 px-4">দোকানের নাম</th>
                <th className="py-3 px-4">মালিকের ইমেইল</th>
                <th className="py-3 px-4">প্ল্যান</th>
                <th className="py-3 px-4">স্ট্যাটাস</th>
                <th className="py-3 px-4">ব্যবহার</th>
                <th className="py-3 px-4">তারিখ</th>
                <th className="py-3 px-4 text-right">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-neutral-400">
                    লোড হচ্ছে...
                  </td>
                </tr>
              ) : fetchError ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-red-500 font-medium">
                    ⚠️ {fetchError}
                  </td>
                </tr>
              ) : filteredStores.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-neutral-400">
                    কোনো দোকান পাওয়া যায়নি।
                  </td>
                </tr>
              ) : (
                filteredStores.map((store) => (
                  <tr
                    key={store.id}
                    className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40 transition"
                  >
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-neutral-100">
                      <div className="flex items-center gap-2">
                        <span>🛍️</span>
                        <span>{store.name}</span>
                      </div>
                      <span className="text-[10px] text-neutral-400 font-mono block mt-0.5">
                        {store.slug}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-neutral-700 dark:text-neutral-300 font-mono">
                      {store.ownerEmail || "—"}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="capitalize px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-semibold text-[11px]">
                        {store.plan}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {store.status === "active" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-800">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          সক্রিয় (Active)
                        </span>
                      ) : store.status === "pending" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-300 dark:border-amber-700 animate-pulse">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                          অনুমোদন বাকি (Pending)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 px-2 py-0.5 rounded-full border border-red-300 dark:border-red-800">
                          স্থগিত (Suspended)
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[10px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                      <div>{store.metrics.members} সদস্য · {store.metrics.channels} চ্যানেল</div>
                      <div>{store.metrics.conversations} chat · {store.metrics.calls} call</div>
                      <div>{store.metrics.messages} message</div>
                    </td>
                    <td className="py-3.5 px-4 text-neutral-500 text-[11px]">
                      {new Date(store.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Approve Button (if pending) */}
                        {store.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(store.id, "approve", store.name)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] transition shadow-2xs cursor-pointer flex items-center gap-1"
                            title="অনুমোদন দিয়ে চালু করুন"
                          >
                            ✓ অনুমোদন
                          </button>
                        )}

                        {/* Suspend / Activate toggle */}
                        {store.status === "active" && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(store.id, "suspend", store.name)}
                            className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg text-[11px] font-medium transition cursor-pointer"
                            title="সাময়িক স্থগিত করুন"
                          >
                            ⏸ স্থগিত
                          </button>
                        )}
                        {store.status === "suspended" && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(store.id, "activate", store.name)}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-medium transition cursor-pointer"
                            title="পুনরায় সক্রিয় করুন"
                          >
                            ▶ চালু করুন
                          </button>
                        )}

                        {/* Switch View to this store */}
                        <button
                          type="button"
                          onClick={() => handleSwitchStore(store.id)}
                          className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg text-[11px] font-medium transition cursor-pointer"
                          title="এই দোকানের ড্যাশবোর্ডে প্রবেশ করুন"
                        >
                          👁️ ড্যাশবোর্ড
                        </button>

                        {/* Delete button */}
                        <button
                          type="button"
                          onClick={() => handleDeleteStore(store.id, store.name)}
                          className="p-1 text-neutral-400 hover:text-red-600 rounded-lg transition cursor-pointer"
                          title="দোকানটি মুছুন"
                        >
                          🗑️
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
          4. CREATE STORE MODAL (Manual Addition by Super Admin)
      ────────────────────────────────────────────────────────────────────────── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xl">🏪</span>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                  নতুন ক্লায়েন্ট দোকান তৈরি করুন
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {createError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-400">
                {createError}
              </div>
            )}

            {createdSuccess && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-700 dark:text-emerald-300">
                {createdSuccess}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  দোকানের নাম (Store Name)
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: ফ্যাশন হাউজ বিডি"
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  ক্লায়েন্টের লগইন ইমেইল (Client Email)
                </label>
                <input
                  type="email"
                  required
                  placeholder="client@gmail.com"
                  value={newStoreEmail}
                  onChange={(e) => setNewStoreEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  লগইন পাসওয়ার্ড (Client Password)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="কমপক্ষে ৬ ডিজিটের পাসওয়ার্ড"
                  value={newStorePassword}
                  onChange={(e) => setNewStorePassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  প্ল্যান নির্ধারণ করুন
                </label>
                <select
                  value={newStorePlan}
                  onChange={(e) => setNewStorePlan(e.target.value as "free" | "pro" | "enterprise")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs font-medium cursor-pointer"
                >
                  <option value="free">ফ্রি ট্রায়াল (Free)</option>
                  <option value="pro">প্রো প্ল্যান (Pro - Unlimited AI)</option>
                  <option value="enterprise">এন্টারপ্রাইজ (Enterprise)</option>
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer"
                >
                  দোকান তৈরি করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
