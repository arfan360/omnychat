"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import AdminBillingPanel from "./AdminBillingPanel";
import AdminMeteringPanel from "./AdminMeteringPanel";
import AdminPlansPanel from "./AdminPlansPanel";
import AdminNoticesPanel from "./AdminNoticesPanel";
import AdminAiAccessPanel from "./AdminAiAccessPanel";

interface PlatformMeta {
  key: string;
  labelBn: string;
  labelEn: string;
  icon: string;
  category: string;
  descriptionBn: string;
  defaultOnApprove: boolean;
}

export interface StoreItem {
  id: string;
  name: string;
  slug: string;
  status: "active" | "pending" | "suspended" | string;
  plan: string;
  businessType: string;
  defaultLocale: string;
  createdAt: string;
  updatedAt: string;
  ownerEmail: string | null;
  permissions: Record<string, boolean>;
  pendingPermissionRequests: number;
  metrics: {
    members: number;
    channels: number;
    conversations: number;
    messages: number;
    calls: number;
    orders: number;
    revenue: string;
    leads: number;
    products: number;
    knowledge: number;
    agents: number;
    campaigns: number;
    smsTransactions: number;
  };
}

interface PermissionRequestItem {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceStatus: string;
  requestedByEmail: string;
  platformKey: string;
  businessDetails: string | null;
  status: "pending" | "approved" | "rejected" | string;
  adminNote: string | null;
  decidedByEmail: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface UserDirectoryItem {
  id: string;
  email: string;
  createdAt: string;
  isSuperAdmin: boolean;
  workspaces: Array<{ id: string; name: string; role: string; status: string }>;
}

interface ChannelDirectoryItem {
  id: string;
  workspaceId: string;
  workspaceName: string;
  channelType: string;
  displayName: string;
  externalAccountId: string | null;
  status: string;
  lastError: string | null;
  lastSyncedAt: string | null;
  aiReplyEnabled: boolean;
  humanHandoffEnabled: boolean;
  createdAt: string;
}

interface AuditLogItem {
  id: string;
  actorEmail: string;
  action: string;
  targetWorkspaceId: string | null;
  targetWorkspaceName: string | null;
  summary: string;
  createdAt: string;
}

interface OverviewSummary {
  totalStores: number;
  activeStores: number;
  pendingStores: number;
  suspendedStores: number;
  totalUsers: number;
  totalChannels: number;
  totalConversations: number;
  totalMessages: number;
  totalCalls: number;
  totalOrders: number;
  totalRevenue: string;
  totalLeads: number;
  totalProducts: number;
  totalContacts: number;
  totalKnowledge: number;
  totalAgents: number;
  totalCampaigns: number;
  totalSmsTransactions: number;
  pendingPermissionRequests: number;
  channelBreakdown: Record<string, { total: number; connected: number; error: number }>;
  planBreakdown: Record<string, number>;
}

interface WorkspaceDetail {
  workspace: {
    id: string;
    name: string;
    slug: string;
    status: string;
    plan: string;
    businessType: string;
    defaultLocale: string;
    createdAt: string;
  };
  members: Array<{ id: string; userId: string; email: string; role: string; joinedAt: string }>;
  permissions: Array<PlatformMeta & { enabled: boolean; grantedByEmail: string | null; note: string | null; updatedAt: string | null }>;
  requests: Array<{ id: string; platformKey: string; businessDetails: string | null; status: string; adminNote: string | null; requestedByEmail: string; createdAt: string }>;
  channels: Array<{ id: string; channelType: string; displayName: string; status: string; lastError: string | null; lastSyncedAt: string | null; aiReplyEnabled: boolean }>;
  recentConversations: Array<{ id: string; status: string; mode: string; lastMessageAt: string }>;
  recentOrders: Array<{ id: string; orderNumber: string; customerName: string; status: string; totalAmount: string; channelType: string; createdAt: string }>;
  recentCalls: Array<{ id: string; direction: string; status: string; transferredTo: string | null; createdAt: string }>;
  recentActivity: Array<{ id: string; actionLabel: string; toolName: string | null; status: string; createdAt: string }>;
  auditLogs: AuditLogItem[];
  metrics: {
    messages: number;
    contacts: number;
    conversations: number;
    orders: number;
    revenue: string;
    leads: number;
    products: number;
    knowledge: number;
    agents: number;
    campaigns: number;
    smsTransactions: number;
    calls: number;
    pendingAiActions: number;
  };
}

type MainTab =
  | "overview"
  | "payments"
  | "metering"
  | "ai_access"
  | "plans"
  | "notices"
  | "stores"
  | "accounts"
  | "requests"
  | "users"
  | "channels"
  | "audit";

function fmtDate(val?: string | null) {
  if (!val) return "—";
  try {
    return new Date(val).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return new Date(val).toLocaleDateString();
  }
}

function fmtMoney(val?: string | number) {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return "৳0";
  return `৳${num.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export default function AdminClientView({ currentAdminEmail }: { currentAdminEmail: string }) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<MainTab>("overview");
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [summary, setSummary] = useState<OverviewSummary | null>(null);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [requests, setRequests] = useState<PermissionRequestItem[]>([]);
  const [users, setUsers] = useState<UserDirectoryItem[]>([]);
  const [channels, setChannels] = useState<ChannelDirectoryItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [sidebarHidden, setSidebarHidden] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("omnichat-admin-sidebar-hidden") === "1";
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab") as MainTab | null;
    const validTabs: MainTab[] = [
      "overview",
      "payments",
      "metering",
      "ai_access",
      "plans",
      "notices",
      "stores",
      "accounts",
      "requests",
      "users",
      "channels",
      "audit",
    ];
    const t = window.setTimeout(() => {
      if (saved) setSidebarHidden(true);
      if (tabParam && validTabs.includes(tabParam)) setActiveTab(tabParam);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const toggleSidebar = () => {
    setSidebarHidden((prev) => {
      const next = !prev;
      window.localStorage.setItem("omnichat-admin-sidebar-hidden", next ? "1" : "0");
      return next;
    });
  };
  const [platformCatalog, setPlatformCatalog] = useState<PlatformMeta[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState<"all" | "pending" | "active" | "suspended">("all");
  const [reqFilter, setReqFilter] = useState<"pending" | "all" | "approved" | "rejected">("pending");
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});

  // Create Store Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreEmail, setNewStoreEmail] = useState("");
  const [newStorePassword, setNewStorePassword] = useState("");
  const [newStorePlan, setNewStorePlan] = useState<"free" | "pro" | "enterprise">("pro");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdSuccess, setCreatedSuccess] = useState<string | null>(null);

  // 360° Workspace Detail Drawer
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [storeDetail, setStoreDetail] = useState<WorkspaceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const notify = useCallback((type: "ok" | "err", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const [res, billRes] = await Promise.all([
        fetch("/api/admin/overview", { cache: "no-store" }),
        fetch("/api/admin/billing", { cache: "no-store" }).catch(() => null),
      ]);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setFetchError(d.error || `সার্ভার ত্রুটি (${res.status})`);
        return;
      }
      const data = await res.json();
      setSummary(data.summary);
      setStores(data.stores || []);
      setRequests(data.permissionRequests || []);
      setUsers(data.users || []);
      setChannels(data.channels || []);
      setAuditLogs(data.auditLogs || []);
      setPlatformCatalog(data.platformCatalog || []);
      if (billRes && billRes.ok) {
        const bd = await billRes.json().catch(() => ({ payments: [] }));
        const list = (bd.payments || []) as Array<{ status?: string }>;
        setPendingPaymentsCount(list.filter((p) => p.status === "pending").length);
      }
    } catch {
      setFetchError("নেটওয়ার্ক সমস্যার কারণে ৩৬০° ডেটা লোড করা যায়নি।");
    } finally {
      setLoading(false);
    }
  }, []);

  const openStore360 = useCallback(async (workspaceId: string) => {
    setSelectedStoreId(workspaceId);
    setDetailLoading(true);
    setStoreDetail(null);
    try {
      const res = await fetch(`/api/admin/workspaces/${workspaceId}`, { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setStoreDetail(d);
      } else {
        notify("err", "দোকানের বিস্তারিত তথ্য লোড করা যায়নি।");
      }
    } catch {
      notify("err", "নেটওয়ার্ক ত্রুটি।");
    } finally {
      setDetailLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const t = window.setTimeout(() => void fetchOverview(), 0);
    return () => window.clearTimeout(t);
  }, [fetchOverview]);

  const getPlatformMeta = (key: string) =>
    platformCatalog.find((p) => p.key === key) ?? {
      key,
      labelBn: key,
      labelEn: key,
      icon: "🔌",
      category: "feature",
      descriptionBn: "",
      defaultOnApprove: false,
    };

  const handleUpdateStatus = async (
    workspaceId: string,
    action: "approve" | "suspend" | "activate",
    name: string
  ) => {
    const label = action === "approve" ? "অনুমোদন" : action === "suspend" ? "স্থগিত" : "পুনরায় সক্রিয়";
    if (!confirm(`আপনি কি "${name}" দোকানটি ${label} করতে চান?`)) return;
    setBusyKey(`ws-${workspaceId}`);
    try {
      const res = await fetch("/api/admin/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, action }),
      });
      if (res.ok) {
        notify("ok", `"${name}" দোকানটি ${label} করা হয়েছে।`);
        await fetchOverview();
        if (selectedStoreId === workspaceId) await openStore360(workspaceId);
      } else {
        notify("err", "স্ট্যাটাস আপডেট করা যায়নি।");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdatePlan = async (workspaceId: string, plan: string, name: string) => {
    setBusyKey(`plan-${workspaceId}`);
    try {
      const res = await fetch("/api/admin/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, action: "update_plan", plan }),
      });
      if (res.ok) {
        notify("ok", `"${name}"-এর প্ল্যান ${plan.toUpperCase()} করা হয়েছে।`);
        await fetchOverview();
        if (selectedStoreId === workspaceId) await openStore360(workspaceId);
      } else {
        notify("err", "প্ল্যান আপডেট ব্যর্থ হয়েছে।");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteStore = async (workspaceId: string, name: string) => {
    if (!confirm(`⚠️ সতর্কবার্তা: "${name}" এবং এর সকল ডেটা স্থায়ীভাবে মুছে ফেলতে চান?`)) return;
    setBusyKey(`del-${workspaceId}`);
    try {
      const res = await fetch(`/api/admin/workspaces?workspaceId=${workspaceId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        notify("ok", `"${name}" দোকানটি মুছে ফেলা হয়েছে।`);
        if (selectedStoreId === workspaceId) {
          setSelectedStoreId(null);
          setStoreDetail(null);
        }
        await fetchOverview();
      } else {
        notify("err", "দোকানটি ডিলিট করা যায়নি।");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleTogglePermission = async (
    workspaceId: string,
    platformKey: string,
    enabled: boolean
  ) => {
    setBusyKey(`perm-${workspaceId}-${platformKey}`);
    try {
      const res = await fetch("/api/admin/permissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "toggle", workspaceId, platformKey, enabled }),
      });
      if (res.ok) {
        const meta = getPlatformMeta(platformKey);
        notify("ok", `${meta.labelBn} ${enabled ? "চালু (ON)" : "বন্ধ (OFF)"} করা হয়েছে।`);
        await fetchOverview();
        if (selectedStoreId === workspaceId) await openStore360(workspaceId);
      } else {
        notify("err", "পারমিশন পরিবর্তন করা যায়নি।");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideRequest = async (
    requestId: string,
    decision: "approved" | "rejected"
  ) => {
    setBusyKey(`req-${requestId}`);
    try {
      const res = await fetch("/api/admin/permissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "decide_request",
          requestId,
          decision,
          adminNote: adminNotes[requestId]?.trim() || undefined,
        }),
      });
      if (res.ok) {
        notify("ok", decision === "approved" ? "অনুমতি অনুরোধ অনুমোদিত ও চালু হয়েছে!" : "অনুরোধটি প্রত্যাখ্যান করা হয়েছে।");
        await fetchOverview();
        if (selectedStoreId) await openStore360(selectedStoreId);
      } else {
        notify("err", "সিদ্ধান্ত সংরক্ষণ করা যায়নি।");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleSwitchStore = (workspaceId: string) => {
    document.cookie = `omnichat_active_workspace=${workspaceId}; path=/; max-age=2592000`;
    router.push("/dashboard");
    router.refresh();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreatedSuccess(null);
    if (!newStoreName.trim() || !newStoreEmail.trim() || !newStorePassword.trim()) {
      setCreateError("দয়া করে সকল তথ্য পূরণ করুন।");
      return;
    }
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
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      setCreatedSuccess(`✅ "${newStoreName}" সফলভাবে তৈরি ও চালু করা হয়েছে!`);
      setNewStoreName("");
      setNewStoreEmail("");
      setNewStorePassword("");
      await fetchOverview();
    } else {
      setCreateError(data.error || "দোকান তৈরি করা যায়নি।");
    }
  };

  // Filtered lists
  const q = search.trim().toLowerCase();
  const filteredStores = stores.filter((s) => {
    const matchQ =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.slug.toLowerCase().includes(q) ||
      (s.ownerEmail ?? "").toLowerCase().includes(q);
    if (!matchQ) return false;
    if (storeFilter === "all") return true;
    return s.status === storeFilter;
  });

  const pendingStores = stores.filter((s) => s.status === "pending");
  const filteredRequests = requests.filter((r) => {
    if (reqFilter !== "all" && r.status !== reqFilter) return false;
    if (!q) return true;
    return (
      r.workspaceName.toLowerCase().includes(q) ||
      r.requestedByEmail.toLowerCase().includes(q) ||
      r.platformKey.toLowerCase().includes(q)
    );
  });

  const filteredUsers = users.filter(
    (u) =>
      !q ||
      u.email.toLowerCase().includes(q) ||
      u.workspaces.some((w) => w.name.toLowerCase().includes(q))
  );

  const filteredChannels = channels.filter(
    (c) =>
      !q ||
      c.displayName.toLowerCase().includes(q) ||
      c.channelType.toLowerCase().includes(q) ||
      c.workspaceName.toLowerCase().includes(q)
  );

  const pendingAccountCount = summary?.pendingStores ?? pendingStores.length;
  const pendingPermReqCount = summary?.pendingPermissionRequests ?? 0;

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[80] px-4 py-3 rounded-2xl text-xs font-bold shadow-2xl border transition ${
            toast.type === "ok"
              ? "bg-emerald-950/95 text-emerald-200 border-emerald-600/60"
              : "bg-red-950/95 text-red-200 border-red-600/60"
          }`}
        >
          {toast.type === "ok" ? "✅ " : "⚠️ "}
          {toast.text}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-800 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              সুপার অ্যাডমিন কন্ট্রোল সেন্টার
            </h1>
            <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/30 uppercase tracking-wider">
              ৩৬০° নিয়ন্ত্রণ
            </span>
          </div>
          <p className="text-xs text-neutral-400 mt-1">
            সব দোকান, ইউজার, চ্যানেল, অর্ডার, কল, অ্যাকাউন্ট অনুমোদন এবং প্ল্যাটফর্ম পারমিশন এক জায়গায় ({currentAdminEmail})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={toggleSidebar}
            className="px-3.5 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 cursor-pointer transition"
          >
            {sidebarHidden ? "» মেনু দেখান" : "« সাইডবার হাইড"}
          </button>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            disabled={loading}
            className="px-3.5 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 cursor-pointer transition disabled:opacity-50"
          >
            🔄 রিফ্রেশ
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreateModal(true);
              setCreateError(null);
              setCreatedSuccess(null);
            }}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm cursor-pointer transition"
          >
            + নতুন দোকান যোগ করুন
          </button>
        </div>
      </div>

      {/* Fetch Error */}
      {fetchError && (
        <div className="p-4 rounded-2xl bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>⚠️ {fetchError}</span>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 rounded-lg text-white font-semibold cursor-pointer"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* Sidebar + Main Content Layout */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {!sidebarHidden && (
        <aside className="w-full lg:w-64 lg:sticky lg:top-24 shrink-0 rounded-2xl bg-neutral-950/90 border border-neutral-800 p-2.5">
          <div className="hidden lg:flex items-center justify-between px-3 pt-1 pb-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              মাস্টার নেভিগেশন
            </p>
            <button
              type="button"
              onClick={toggleSidebar}
              className="text-[10px] text-neutral-400 hover:text-white cursor-pointer"
              title="সাইডবার হাইড করুন"
            >
              « হাইড
            </button>
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
            {([
              { id: "overview", icon: "📊", label: "৩৬০° ওভারভিউ" },
              {
                id: "payments",
                icon: "💰",
                label: "পেমেন্ট ও রিচার্জ",
                badge: pendingPaymentsCount,
                badgeColor: "bg-emerald-500",
              },
              { id: "metering", icon: "🎟️", label: "টোকেন, রেট ও নম্বর" },
              { id: "ai_access", icon: "🔑", label: "AI API অ্যাক্সেস" },
              { id: "plans", icon: "📦", label: "প্ল্যান ও প্রাইসিং" },
              { id: "notices", icon: "📣", label: "নোটিস ও ফিচার রিকোয়েস্ট" },
              {
                id: "accounts",
                icon: "⏳",
                label: "অ্যাকাউন্ট অনুমোদন",
                badge: pendingAccountCount,
                badgeColor: "bg-amber-500",
              },
              {
                id: "requests",
                icon: "🛡️",
                label: "অনুমতি অনুরোধ",
                badge: pendingPermReqCount,
                badgeColor: "bg-blue-500",
              },
              { id: "stores", icon: "🏪", label: `সকল দোকান (${stores.length})` },
              { id: "users", icon: "👥", label: `ইউজার (${users.length})` },
              { id: "channels", icon: "🔗", label: `চ্যানেল (${channels.length})` },
              { id: "audit", icon: "📜", label: `অডিট লগ (${auditLogs.length})` },
            ] as Array<{ id: MainTab; icon: string; label: string; badge?: number; badgeColor?: string }>).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`shrink-0 lg:w-full px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-between gap-2 text-left ${
                  activeTab === t.id
                    ? "bg-purple-600 text-white shadow-md"
                    : "text-neutral-300 hover:text-white hover:bg-neutral-800/80"
                }`}
              >
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <span>{t.icon}</span>
                  <span>{t.label}</span>
                </span>
                {t.badge && t.badge > 0 ? (
                  <span className={`${t.badgeColor ?? "bg-amber-500"} text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full animate-pulse`}>
                    {t.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </aside>
        )}

        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Quick Payment Recharge Alert Banner on Overview */}
          {activeTab === "overview" && pendingPaymentsCount > 0 && (
            <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-700/60 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-emerald-300">
                  💰 {pendingPaymentsCount}টি নতুন টাকা / রিচার্জ অনুরোধ অনুমোদনের অপেক্ষায়
                </p>
                <p className="text-xs text-emerald-200/80 mt-0.5">
                  যাচাই করে অনুমোদন দিলে ব্যালেন্স/টোকেন যোগ হয়ে AI স্বয়ংক্রিয়ভাবে চালু হবে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("payments")}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                পেমেন্ট অনুরোধ দেখুন →
              </button>
            </div>
          )}

          {/* TAB: PAYMENTS & RECHARGE REQUESTS */}
          {activeTab === "payments" && <AdminBillingPanel />}

          {/* TAB: TOKEN QUOTA, RATES & PAYMENT ACCOUNTS */}
          {activeTab === "metering" && <AdminMeteringPanel />}

          {/* TAB: DUAL AI API ACCESS CONTROL (BYOK + allowAdminApi) */}
          {activeTab === "ai_access" && (
            <AdminAiAccessPanel
              onToast={(type, text) => {
                setToast({ type, text });
                window.setTimeout(() => setToast(null), 4000);
              }}
            />
          )}

          {/* TAB: DYNAMIC PLANS & PRICING */}
          {activeTab === "plans" && <AdminPlansPanel />}

          {/* TAB: NOTICES & FEATURE REQUESTS */}
          {activeTab === "notices" && <AdminNoticesPanel />}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: 360° OVERVIEW                                                 */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Action Needed Alert Banner */}
          {(pendingAccountCount > 0 || pendingPermReqCount > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingAccountCount > 0 && (
                <div className="p-4 rounded-2xl bg-amber-950/40 border border-amber-700/60 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-amber-300">
                      ⏳ {pendingAccountCount}টি নতুন অ্যাকাউন্ট অনুমোদনের অপেক্ষায়
                    </p>
                    <p className="text-xs text-amber-200/80 mt-0.5">
                      নতুন ক্লায়েন্টরা আপনার অনুমোদনের আগে ড্যাশবোর্ডে ঢুকতে পারবে না।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("accounts")}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                  >
                    যাচাই করুন →
                  </button>
                </div>
              )}

              {pendingPermReqCount > 0 && (
                <div className="p-4 rounded-2xl bg-purple-950/40 border border-purple-700/60 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-purple-300">
                      🔐 {pendingPermReqCount}টি প্ল্যাটফর্ম অনুমতির অনুরোধ পেন্ডিং
                    </p>
                    <p className="text-xs text-purple-200/80 mt-0.5">
                      মার্চেন্টরা Facebook / WhatsApp / Voice ইত্যাদির অনুমতি চেয়েছে।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("requests")}
                    className="px-3.5 py-2 bg-purple-500 hover:bg-purple-400 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                  >
                    অনুমতি দিন →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 360° KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: "মোট দোকান", val: summary?.totalStores ?? 0, sub: `${summary?.activeStores ?? 0} সক্রিয় · ${summary?.suspendedStores ?? 0} স্থগিত`, color: "text-white", icon: "🏪" },
              { label: "অনুমোদন বাকি", val: summary?.pendingStores ?? 0, sub: "নতুন অ্যাকাউন্ট", color: "text-amber-400", icon: "⏳" },
              { label: "পারমিশন রিকোয়েস্ট", val: summary?.pendingPermissionRequests ?? 0, sub: "প্ল্যাটফর্ম অনুমতি", color: "text-purple-400", icon: "🔐" },
              { label: "মোট ইউজার", val: summary?.totalUsers ?? 0, sub: "রেজিস্টার্ড", color: "text-sky-400", icon: "👥" },
              { label: "সংযুক্ত চ্যানেল", val: summary?.totalChannels ?? 0, sub: "সব প্ল্যাটফর্ম", color: "text-emerald-400", icon: "🔌" },
              { label: "মোট কনভারসেশন", val: summary?.totalConversations ?? 0, sub: `${summary?.totalContacts ?? 0} কন্টাক্ট`, color: "text-indigo-400", icon: "💬" },
              { label: "মোট মেসেজ", val: summary?.totalMessages ?? 0, sub: "ইন/আউট", color: "text-violet-400", icon: "✉️" },
              { label: "মোট AI কল", val: summary?.totalCalls ?? 0, sub: "ভয়েস ও লাইভ", color: "text-blue-400", icon: "🎙️" },
              { label: "মোট অর্ডার ও রেভিনিউ", val: summary?.totalOrders ?? 0, sub: fmtMoney(summary?.totalRevenue), color: "text-emerald-300", icon: "📦" },
              { label: "লিড / প্রোডাক্ট / SMS", val: summary?.totalLeads ?? 0, sub: `${summary?.totalProducts ?? 0} প্রোডাক্ট · ${summary?.totalSmsTransactions ?? 0} SMS`, color: "text-cyan-400", icon: "🎯" },
            ].map((k) => (
              <div
                key={k.label}
                className="p-4 rounded-2xl bg-neutral-950/70 border border-neutral-800 hover:border-neutral-700 transition"
              >
                <div className="flex items-center justify-between text-xs text-neutral-400">
                  <span>{k.label}</span>
                  <span>{k.icon}</span>
                </div>
                <div className={`text-2xl font-black mt-1.5 ${k.color}`}>
                  {loading ? "…" : k.val}
                </div>
                <div className="text-[10px] text-neutral-500 mt-0.5">{k.sub}</div>
              </div>
            ))}
          </div>

          {/* Analytics Row: Channel Breakdown + Plan Breakdown + System AI Assets */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-neutral-950/70 border border-neutral-800 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                চ্যানেল ব্রেকডাউন (সকল দোকান)
              </h3>
              {Object.keys(summary?.channelBreakdown ?? {}).length === 0 ? (
                <p className="text-xs text-neutral-500 py-4 text-center">এখনো কোনো চ্যানেল সংযুক্ত নেই।</p>
              ) : (
                <div className="space-y-2.5">
                  {Object.entries(summary?.channelBreakdown ?? {}).map(([type, stat]) => {
                    const meta = getPlatformMeta(type);
                    const totalCh = Math.max(summary?.totalChannels ?? 1, 1);
                    const pct = Math.round((stat.total / totalCh) * 100);
                    return (
                      <div key={type} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-200 font-medium">{meta.icon} {meta.labelBn}</span>
                          <span className="text-neutral-400">{stat.connected}/{stat.total} চালু</span>
                        </div>
                        <div className="h-2 rounded-full bg-neutral-800 overflow-hidden">
                          <div className="h-full rounded-full bg-purple-500" style={{ width: `${Math.max(pct, 8)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="p-5 rounded-2xl bg-neutral-950/70 border border-neutral-800 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                প্ল্যান ডিস্ট্রিবিউশন
              </h3>
              <div className="space-y-2.5">
                {[
                  { key: "free", label: "Free Trial", color: "bg-neutral-400" },
                  { key: "pro", label: "Pro Plan", color: "bg-blue-500" },
                  { key: "enterprise", label: "Enterprise", color: "bg-purple-500" },
                ].map((p) => {
                  const cnt = summary?.planBreakdown?.[p.key] ?? 0;
                  const pct = Math.round((cnt / Math.max(summary?.totalStores ?? 1, 1)) * 100);
                  return (
                    <div key={p.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-neutral-200 font-medium">{p.label}</span>
                        <span className="text-neutral-400">{cnt}টি ({pct}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-neutral-800 overflow-hidden">
                        <div className={`h-full rounded-full ${p.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="pt-3 border-t border-neutral-800 grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-base font-black text-white">{summary?.totalAgents ?? 0}</p>
                  <p className="text-[10px] text-neutral-500">AI এজেন্ট</p>
                </div>
                <div>
                  <p className="text-base font-black text-white">{summary?.totalKnowledge ?? 0}</p>
                  <p className="text-[10px] text-neutral-500">নলেজ</p>
                </div>
                <div>
                  <p className="text-base font-black text-white">{summary?.totalCampaigns ?? 0}</p>
                  <p className="text-[10px] text-neutral-500">ক্যাম্পেইন</p>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-neutral-950/70 border border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                  সাম্প্রতিক অডিট লগ
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("audit")}
                  className="text-[11px] text-purple-400 hover:underline cursor-pointer"
                >
                  সব দেখুন →
                </button>
              </div>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-neutral-500 py-4 text-center">এখনো কোনো অ্যাকশন রেকর্ড হয়নি।</p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                  {auditLogs.slice(0, 6).map((log) => (
                    <div key={log.id} className="p-2.5 rounded-xl bg-neutral-900/90 border border-neutral-800 text-[11px]">
                      <p className="text-neutral-200 font-medium leading-snug">{log.summary}</p>
                      <p className="text-neutral-500 mt-1 flex items-center justify-between">
                        <span>{log.actorEmail}</span>
                        <span>{fmtDate(log.createdAt)}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Quick Stores Snapshot */}
          <div className="p-5 rounded-2xl bg-neutral-950/70 border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                দোকানসমূহ (ক্লিক করলে ৩৬০° ভিউ খুলবে)
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab("stores")}
                className="text-[11px] text-purple-400 hover:underline cursor-pointer"
              >
                সব পরিচালনা →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {stores.slice(0, 6).map((s) => {
                const enabledCount = Object.values(s.permissions || {}).filter(Boolean).length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void openStore360(s.id)}
                    className="text-left p-4 rounded-2xl bg-neutral-900/90 hover:bg-neutral-800/90 border border-neutral-800 hover:border-purple-500/60 transition cursor-pointer space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-white truncate">🛍️ {s.name}</p>
                        <p className="text-[11px] text-neutral-400 truncate font-mono">{s.ownerEmail || "—"}</p>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          s.status === "active"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : s.status === "pending"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-red-500/20 text-red-300"
                        }`}
                      >
                        {s.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] text-neutral-300">
                      <span className="px-2 py-0.5 rounded-md bg-neutral-800">{s.metrics.channels} চ্যানেল</span>
                      <span className="px-2 py-0.5 rounded-md bg-neutral-800">{s.metrics.conversations} চ্যাট</span>
                      <span className="px-2 py-0.5 rounded-md bg-neutral-800">{s.metrics.calls} কল</span>
                      <span className="px-2 py-0.5 rounded-md bg-neutral-800">{s.metrics.orders} অর্ডার</span>
                      <span className="px-2 py-0.5 rounded-md bg-purple-950/70 text-purple-300 border border-purple-700/40">
                        {enabledCount}/{platformCatalog.length} অনুমতি
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: ACCOUNT APPROVAL QUEUE                                        */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "accounts" && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-neutral-950/70 border border-neutral-800">
            <h2 className="text-sm font-bold text-white">নতুন অ্যাকাউন্ট অনুমোদনের তালিকা ({pendingStores.length})</h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              নতুন সাইন-আপ করা প্রতিটি দোকান এখানে আসবে। অনুমোদন দিলে ডিফল্ট ফিচারগুলো চালু হয়ে যাবে এবং ইউজার ড্যাশবোর্ডে প্রবেশ করতে পারবে।
            </p>
          </div>

          {pendingStores.length === 0 ? (
            <div className="p-10 rounded-2xl bg-neutral-950/60 border border-dashed border-neutral-700 text-center text-neutral-400 text-xs">
              এই মুহূর্তে কোনো নতুন অ্যাকাউন্ট অনুমোদনের অপেক্ষায় নেই।
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingStores.map((s) => (
                <div key={s.id} className="p-5 rounded-2xl bg-neutral-950/80 border border-amber-700/50 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-white">🏪 {s.name}</h3>
                      <p className="text-xs text-neutral-400 font-mono">{s.ownerEmail || "—"}</p>
                      <p className="text-[11px] text-neutral-500 mt-1">Slug: {s.slug} · তারিখ: {fmtDate(s.createdAt)}</p>
                    </div>
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
                      Pending
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-800">
                    <button
                      type="button"
                      disabled={busyKey === `ws-${s.id}`}
                      onClick={() => void handleUpdateStatus(s.id, "approve", s.name)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      ✓ অনুমোদন করুন (Approve)
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `ws-${s.id}`}
                      onClick={() => void handleUpdateStatus(s.id, "suspend", s.name)}
                      className="px-3.5 py-2 rounded-xl bg-red-950 hover:bg-red-900 border border-red-700/60 text-red-200 text-xs font-semibold cursor-pointer"
                    >
                      ✕ স্থগিত করুন
                    </button>
                    <button
                      type="button"
                      onClick={() => void openStore360(s.id)}
                      className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold cursor-pointer ml-auto"
                    >
                      🔍 ৩৬০° দেখুন
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: PLATFORM PERMISSION REQUESTS                                  */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "requests" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 bg-neutral-950 border border-neutral-800 rounded-xl">
              {(["pending", "all", "approved", "rejected"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReqFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    reqFilter === f ? "bg-purple-600 text-white" : "text-neutral-400 hover:text-white"
                  }`}
                >
                  {f === "pending" ? `পেন্ডিং (${pendingPermReqCount})` : f === "all" ? `সকল (${requests.length})` : f === "approved" ? "অনুমোদিত" : "প্রত্যাখ্যাত"}
                </button>
              ))}
            </div>
            <input
              type="text"
              placeholder="দোকান, ইমেইল বা প্ল্যাটফর্ম খুঁজুন..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-3.5 py-2 text-xs rounded-xl border border-neutral-700 bg-neutral-950 text-neutral-200 focus:outline-none focus:border-purple-500 w-full sm:w-64"
            />
          </div>

          {filteredRequests.length === 0 ? (
            <div className="p-10 rounded-2xl bg-neutral-950/60 border border-dashed border-neutral-700 text-center text-neutral-400 text-xs">
              কোনো প্ল্যাটফর্ম অনুমতির অনুরোধ পাওয়া যায়নি।
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((r) => {
                const meta = getPlatformMeta(r.platformKey);
                return (
                  <div
                    key={r.id}
                    className={`p-5 rounded-2xl bg-neutral-950/80 border space-y-3 ${
                      r.status === "pending" ? "border-purple-600/60" : "border-neutral-800"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg">{meta.icon}</span>
                          <span className="font-bold text-sm text-white">{meta.labelBn}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-neutral-800 text-neutral-300">
                            {r.platformKey}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              r.status === "pending"
                                ? "bg-amber-500/20 text-amber-300"
                                : r.status === "approved"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {r.status === "pending" ? "অপেক্ষমাণ" : r.status === "approved" ? "অনুমোদিত" : "প্রত্যাখ্যাত"}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-300">
                          দোকান: <strong className="text-white">{r.workspaceName}</strong> · অনুরোধকারী: <span className="font-mono text-neutral-400">{r.requestedByEmail}</span> · {fmtDate(r.createdAt)}
                        </p>
                        {r.businessDetails && (
                          <p className="text-xs text-neutral-300 bg-neutral-900 border border-neutral-800 rounded-xl p-2.5 mt-1">
                            📝 {r.businessDetails}
                          </p>
                        )}
                        {r.adminNote && r.status !== "pending" && (
                          <p className="text-[11px] text-neutral-400">
                            অ্যাডমিন নোট ({r.decidedByEmail}): {r.adminNote}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void openStore360(r.workspaceId)}
                        className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-semibold cursor-pointer self-start shrink-0"
                      >
                        🔍 দোকান দেখুন
                      </button>
                    </div>

                    {r.status === "pending" && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-3 border-t border-neutral-800">
                        <input
                          type="text"
                          placeholder="অ্যাডমিন নোট লিখুন (ঐচ্ছিক)..."
                          value={adminNotes[r.id] ?? ""}
                          onChange={(e) => setAdminNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="flex-1 px-3 py-2 text-xs rounded-xl bg-neutral-900 border border-neutral-700 text-neutral-200 focus:outline-none focus:border-purple-500"
                        />
                        <button
                          type="button"
                          disabled={busyKey === `req-${r.id}`}
                          onClick={() => void handleDecideRequest(r.id, "approved")}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          ✓ অনুমোদন ও চালু করুন
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `req-${r.id}`}
                          onClick={() => void handleDecideRequest(r.id, "rejected")}
                          className="px-4 py-2 rounded-xl bg-red-950 hover:bg-red-900 border border-red-700/60 text-red-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          ✕ প্রত্যাখ্যান
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 4: ALL STORES TABLE                                              */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "stores" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-neutral-950 border border-neutral-800 rounded-xl">
              {(["all", "pending", "active", "suspended"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStoreFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    storeFilter === f ? "bg-purple-600 text-white" : "text-neutral-400 hover:text-white"
                  }`}
                >
                  {f === "all" ? `সকল (${stores.length})` : f === "pending" ? `অনুমোদন বাকি (${pendingAccountCount})` : f === "active" ? `সক্রিয় (${summary?.activeStores ?? 0})` : `স্থগিত (${summary?.suspendedStores ?? 0})`}
                </button>
              ))}
            </div>
            <input
              type="text"
              placeholder="দোকানের নাম বা মালিকের ইমেইল..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-3.5 py-2 text-xs rounded-xl border border-neutral-700 bg-neutral-950 text-neutral-200 focus:outline-none focus:border-purple-500 w-full sm:w-64"
            />
          </div>

          <div className="bg-neutral-950/80 rounded-2xl border border-neutral-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-900 border-b border-neutral-800 text-neutral-400 uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-4">দোকান</th>
                    <th className="py-3 px-4">মালিক</th>
                    <th className="py-3 px-4">প্ল্যান</th>
                    <th className="py-3 px-4">স্ট্যাটাস</th>
                    <th className="py-3 px-4">৩৬০° মেট্রিক্স</th>
                    <th className="py-3 px-4">অনুমতি</th>
                    <th className="py-3 px-4 text-right">কন্ট্রোল</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/80">
                  {loading ? (
                    <tr><td colSpan={7} className="py-8 text-center text-neutral-500">লোড হচ্ছে...</td></tr>
                  ) : filteredStores.length === 0 ? (
                    <tr><td colSpan={7} className="py-8 text-center text-neutral-500">কোনো দোকান পাওয়া যায়নি।</td></tr>
                  ) : (
                    filteredStores.map((s) => {
                      const enabledCnt = Object.values(s.permissions || {}).filter(Boolean).length;
                      return (
                        <tr key={s.id} className="hover:bg-neutral-900/60 transition">
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => void openStore360(s.id)}
                              className="text-left group cursor-pointer"
                            >
                              <div className="font-bold text-white group-hover:text-purple-300 transition">🛍️ {s.name}</div>
                              <div className="text-[10px] text-neutral-500 font-mono">{s.slug}</div>
                            </button>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-neutral-300 text-[11px]">{s.ownerEmail || "—"}</td>
                          <td className="py-3.5 px-4">
                            <select
                              value={s.plan}
                              disabled={busyKey === `plan-${s.id}`}
                              onChange={(e) => void handleUpdatePlan(s.id, e.target.value, s.name)}
                              className="bg-neutral-900 border border-neutral-700 rounded-lg px-2 py-1 text-[11px] text-neutral-200 cursor-pointer"
                            >
                              <option value="free">Free</option>
                              <option value="pro">Pro</option>
                              <option value="enterprise">Enterprise</option>
                            </select>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                s.status === "active"
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                  : s.status === "pending"
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/30 animate-pulse"
                                  : "bg-red-500/20 text-red-300 border border-red-500/30"
                              }`}
                            >
                              {s.status === "active" ? "সক্রিয়" : s.status === "pending" ? "পেন্ডিং" : "স্থগিত"}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[10px] text-neutral-400 whitespace-nowrap">
                            <div>{s.metrics.members} সদস্য · {s.metrics.channels} চ্যানেল · {s.metrics.conversations} চ্যাট</div>
                            <div>{s.metrics.messages} মেসেজ · {s.metrics.calls} কল · {s.metrics.orders} অর্ডার ({fmtMoney(s.metrics.revenue)})</div>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-purple-950/70 text-purple-300 border border-purple-700/40">
                              {enabledCnt}/{platformCatalog.length} চালু
                            </span>
                            {s.pendingPermissionRequests > 0 && (
                              <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500 text-neutral-950">
                                +{s.pendingPermissionRequests}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void openStore360(s.id)}
                                className="px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                              >
                                ৩৬০°
                              </button>
                              {s.status === "pending" && (
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateStatus(s.id, "approve", s.name)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                >
                                  ✓ অনুমোদন
                                </button>
                              )}
                              {s.status === "active" && (
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateStatus(s.id, "suspend", s.name)}
                                  className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-[11px] cursor-pointer"
                                >
                                  ⏸
                                </button>
                              )}
                              {s.status === "suspended" && (
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateStatus(s.id, "activate", s.name)}
                                  className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] cursor-pointer"
                                >
                                  ▶
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleSwitchStore(s.id)}
                                className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-[11px] cursor-pointer"
                                title="এই দোকানের ড্যাশবোর্ডে প্রবেশ"
                              >
                                👁️
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteStore(s.id, s.name)}
                                className="px-2 py-1 text-neutral-400 hover:text-red-400 rounded-lg text-[11px] cursor-pointer"
                                title="দোকান মুছুন"
                              >
                                🗑️
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 5: USERS DIRECTORY                                               */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "users" && (
        <div className="space-y-4">
          <input
            type="text"
            placeholder="ইমেইল বা দোকানের নাম দিয়ে ইউজার খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3.5 py-2 text-xs rounded-xl border border-neutral-700 bg-neutral-950 text-neutral-200 focus:outline-none focus:border-purple-500 w-full sm:w-80"
          />
          <div className="bg-neutral-950/80 rounded-2xl border border-neutral-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-900 border-b border-neutral-800 text-neutral-400 uppercase text-[10px]">
                    <th className="py-3 px-4">ইমেইল</th>
                    <th className="py-3 px-4">ধরন</th>
                    <th className="py-3 px-4">সংযুক্ত দোকানসমূহ</th>
                    <th className="py-3 px-4">অ্যাকাউন্ট তৈরির তারিখ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/80">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-neutral-900/60">
                      <td className="py-3.5 px-4 font-mono text-white font-semibold">{u.email}</td>
                      <td className="py-3.5 px-4">
                        {u.isSuperAdmin ? (
                          <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/40">
                            Super Admin
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300">
                            মার্চেন্ট
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {u.workspaces.length === 0 ? (
                            <span className="text-neutral-500">কোনো দোকান নেই</span>
                          ) : (
                            u.workspaces.map((w) => (
                              <button
                                key={w.id}
                                type="button"
                                onClick={() => void openStore360(w.id)}
                                className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-purple-900/60 text-neutral-200 text-[10px] cursor-pointer"
                              >
                                {w.name} ({w.role} · {w.status})
                              </button>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-neutral-400">{fmtDate(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 6: ALL CONNECTED CHANNELS                                        */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "channels" && (
        <div className="space-y-4">
          <input
            type="text"
            placeholder="চ্যানেল বা দোকানের নাম খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3.5 py-2 text-xs rounded-xl border border-neutral-700 bg-neutral-950 text-neutral-200 focus:outline-none focus:border-purple-500 w-full sm:w-80"
          />
          <div className="bg-neutral-950/80 rounded-2xl border border-neutral-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-900 border-b border-neutral-800 text-neutral-400 uppercase text-[10px]">
                    <th className="py-3 px-4">প্ল্যাটফর্ম</th>
                    <th className="py-3 px-4">ডিসপ্লে নাম</th>
                    <th className="py-3 px-4">দোকান</th>
                    <th className="py-3 px-4">স্ট্যাটাস</th>
                    <th className="py-3 px-4">AI / Handoff</th>
                    <th className="py-3 px-4">সর্বশেষ সিঙ্ক / ত্রুটি</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/80">
                  {filteredChannels.length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-neutral-500">কোনো চ্যানেল পাওয়া যায়নি।</td></tr>
                  ) : (
                    filteredChannels.map((c) => {
                      const meta = getPlatformMeta(c.channelType);
                      return (
                        <tr key={c.id} className="hover:bg-neutral-900/60">
                          <td className="py-3.5 px-4 font-semibold text-white">{meta.icon} {meta.labelBn}</td>
                          <td className="py-3.5 px-4 text-neutral-200">{c.displayName}</td>
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => void openStore360(c.workspaceId)}
                              className="text-purple-400 hover:underline cursor-pointer"
                            >
                              {c.workspaceName}
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                c.status === "connected"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : c.status === "error"
                                  ? "bg-red-500/20 text-red-300"
                                  : "bg-neutral-800 text-neutral-400"
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-neutral-300">
                            AI: {c.aiReplyEnabled ? "ON" : "OFF"} · Human: {c.humanHandoffEnabled ? "ON" : "OFF"}
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-neutral-400">
                            {c.lastError ? (
                              <span className="text-red-400">⚠️ {c.lastError}</span>
                            ) : (
                              fmtDate(c.lastSyncedAt || c.createdAt)
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* TAB 7: AUDIT LOG                                                     */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeTab === "audit" && (
        <div className="bg-neutral-950/80 rounded-2xl border border-neutral-800 overflow-hidden">
          <div className="p-4 border-b border-neutral-800">
            <h2 className="text-sm font-bold text-white">সুপার অ্যাডমিন অডিট লগ (সর্বশেষ ৮০টি)</h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              সকল অনুমোদন, স্থগিতাদেশ, প্ল্যান পরিবর্তন ও পারমিশন পরিবর্তনের স্থায়ী ইতিহাস।
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-neutral-500 text-xs">এখনো কোনো অডিট রেকর্ড নেই।</div>
          ) : (
            <div className="divide-y divide-neutral-800/80">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-neutral-100 font-medium">{log.summary}</p>
                    <p className="text-[11px] text-neutral-500 mt-0.5 font-mono">
                      {log.action} · {log.actorEmail}
                      {log.targetWorkspaceName ? ` · ${log.targetWorkspaceName}` : ""}
                    </p>
                  </div>
                  <span className="text-[11px] text-neutral-400 shrink-0">{fmtDate(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 360° SINGLE-WORKSPACE DRILLDOWN MODAL                                */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {selectedStoreId && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-neutral-950 border border-neutral-700 rounded-3xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-neutral-800 flex items-start justify-between gap-3 bg-neutral-900/90">
              <div>
                <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <span>🔭</span>
                  <span>{storeDetail?.workspace.name || "লোড হচ্ছে..."}</span>
                  {storeDetail && (
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        storeDetail.workspace.status === "active"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : storeDetail.workspace.status === "pending"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      {storeDetail.workspace.status}
                    </span>
                  )}
                </h2>
                {storeDetail && (
                  <p className="text-xs text-neutral-400 font-mono mt-0.5">
                    {storeDetail.workspace.slug} · ID: {storeDetail.workspace.id}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStoreId(null);
                  setStoreDetail(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold cursor-pointer"
              >
                ✕ বন্ধ করুন
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {detailLoading || !storeDetail ? (
                <div className="py-16 text-center text-neutral-400 text-sm">দোকানের ৩৬০° তথ্য লোড হচ্ছে...</div>
              ) : (
                <>
                  {/* Quick Action Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    {storeDetail.workspace.status === "pending" && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(storeDetail.workspace.id, "approve", storeDetail.workspace.name)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                      >
                        ✓ অনুমোদন করুন
                      </button>
                    )}
                    {storeDetail.workspace.status === "active" && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(storeDetail.workspace.id, "suspend", storeDetail.workspace.name)}
                        className="px-4 py-2 rounded-xl bg-red-950 hover:bg-red-900 border border-red-700/60 text-red-200 text-xs font-bold cursor-pointer"
                      >
                        ⏸ স্থগিত করুন
                      </button>
                    )}
                    {storeDetail.workspace.status === "suspended" && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(storeDetail.workspace.id, "activate", storeDetail.workspace.name)}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                      >
                        ▶ পুনরায় চালু করুন
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSwitchStore(storeDetail.workspace.id)}
                      className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold cursor-pointer"
                    >
                      👁️ এই দোকানের ড্যাশবোর্ডে ঢুকুন
                    </button>
                    <select
                      value={storeDetail.workspace.plan}
                      onChange={(e) => void handleUpdatePlan(storeDetail.workspace.id, e.target.value, storeDetail.workspace.name)}
                      className="px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-700 text-xs text-white cursor-pointer"
                    >
                      <option value="free">Plan: Free</option>
                      <option value="pro">Plan: Pro</option>
                      <option value="enterprise">Plan: Enterprise</option>
                    </select>
                  </div>

                  {/* Store Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                    {[
                      { l: "চ্যাট", v: storeDetail.metrics.conversations },
                      { l: "মেসেজ", v: storeDetail.metrics.messages },
                      { l: "কন্টাক্ট", v: storeDetail.metrics.contacts },
                      { l: "AI কল", v: storeDetail.metrics.calls },
                      { l: "অর্ডার", v: `${storeDetail.metrics.orders} (${fmtMoney(storeDetail.metrics.revenue)})` },
                      { l: "লিড / প্রোডাক্ট", v: `${storeDetail.metrics.leads} / ${storeDetail.metrics.products}` },
                      { l: "AI এজেন্ট", v: storeDetail.metrics.agents },
                      { l: "নলেজ", v: storeDetail.metrics.knowledge },
                      { l: "ক্যাম্পেইন", v: storeDetail.metrics.campaigns },
                      { l: "SMS হিসাব", v: storeDetail.metrics.smsTransactions },
                      { l: "পেন্ডিং AI অ্যাকশন", v: storeDetail.metrics.pendingAiActions },
                      { l: "সদস্য", v: storeDetail.members.length },
                    ].map((m) => (
                      <div key={m.l} className="p-3 rounded-xl bg-neutral-900 border border-neutral-800">
                        <p className="text-[10px] text-neutral-400">{m.l}</p>
                        <p className="text-sm font-black text-white mt-0.5">{m.v}</p>
                      </div>
                    ))}
                  </div>

                  {/* LIVE PERMISSION TOGGLES */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                      🔐 প্ল্যাটফর্ম ও ফিচার অনুমতি কন্ট্রোল (ON / OFF)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {storeDetail.permissions.map((p) => {
                        const busy = busyKey === `perm-${storeDetail.workspace.id}-${p.key}`;
                        return (
                          <div
                            key={p.key}
                            className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                              p.enabled
                                ? "bg-emerald-950/30 border-emerald-700/50"
                                : "bg-neutral-900 border-neutral-800"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                {p.icon} {p.labelBn}
                              </p>
                              <p className="text-[10px] text-neutral-400 truncate">
                                {p.enabled ? `অনুমোদিত (${p.grantedByEmail || "system"})` : "বন্ধ — অনুমতি দেওয়া হয়নি"}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTogglePermission(storeDetail.workspace.id, p.key, !p.enabled)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer transition disabled:opacity-50 ${
                                p.enabled
                                  ? "bg-emerald-600 hover:bg-red-600 text-white"
                                  : "bg-neutral-800 hover:bg-emerald-600 text-neutral-200 hover:text-white border border-neutral-700"
                              }`}
                            >
                              {p.enabled ? "✓ চালু (বন্ধ করুন)" : "🔒 বন্ধ (চালু করুন)"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Members & Channels */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-2.5">
                      <h4 className="text-xs font-bold text-neutral-300">👥 সদস্য তালিকা ({storeDetail.members.length})</h4>
                      {storeDetail.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-neutral-950">
                          <span className="font-mono text-neutral-200 truncate">{m.email}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-neutral-800 text-purple-300 uppercase">{m.role}</span>
                        </div>
                      ))}
                    </div>

                    <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-2.5">
                      <h4 className="text-xs font-bold text-neutral-300">🔌 সংযুক্ত চ্যানেল ({storeDetail.channels.length})</h4>
                      {storeDetail.channels.length === 0 ? (
                        <p className="text-xs text-neutral-500">কোনো চ্যানেল সংযুক্ত নেই।</p>
                      ) : (
                        storeDetail.channels.map((c) => (
                          <div key={c.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-neutral-950">
                            <span className="text-neutral-200 truncate">
                              {getPlatformMeta(c.channelType).icon} {c.displayName} ({c.channelType})
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${c.status === "connected" ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}`}>
                              {c.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Recent Orders & Calls & Activity */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-2">
                      <h4 className="text-xs font-bold text-neutral-300">📦 সাম্প্রতিক অর্ডার</h4>
                      {storeDetail.recentOrders.length === 0 ? (
                        <p className="text-xs text-neutral-500">কোনো অর্ডার নেই।</p>
                      ) : (
                        storeDetail.recentOrders.map((o) => (
                          <div key={o.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-neutral-950">
                            <span>#{o.orderNumber} · {o.customerName}</span>
                            <span className="text-emerald-400 font-bold">{fmtMoney(o.totalAmount)} ({o.status})</span>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-2">
                      <h4 className="text-xs font-bold text-neutral-300">🧾 সাম্প্রতিক AI অ্যাক্টিভিটি</h4>
                      {storeDetail.recentActivity.length === 0 ? (
                        <p className="text-xs text-neutral-500">কোনো অ্যাক্টিভিটি নেই।</p>
                      ) : (
                        storeDetail.recentActivity.slice(0, 6).map((a) => (
                          <div key={a.id} className="text-[11px] p-2 rounded-lg bg-neutral-950 flex items-center justify-between gap-2">
                            <span className="text-neutral-200 truncate">{a.actionLabel}</span>
                            <span className="text-neutral-500 shrink-0">{fmtDate(a.createdAt)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* CREATE STORE MODAL                                                   */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-neutral-950 border border-neutral-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
              <h3 className="text-base font-bold text-white">🏪 নতুন ক্লায়েন্ট দোকান তৈরি করুন</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            {createError && <div className="p-3 bg-red-950/60 border border-red-700 rounded-xl text-xs text-red-200">{createError}</div>}
            {createdSuccess && <div className="p-3 bg-emerald-950/60 border border-emerald-700 rounded-xl text-xs text-emerald-200">{createdSuccess}</div>}
            <form onSubmit={handleCreateSubmit} className="space-y-3">
              <input
                type="text"
                required
                placeholder="দোকানের নাম (যেমন: ফ্যাশন হাউজ বিডি)"
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs text-white"
              />
              <input
                type="email"
                required
                placeholder="ক্লায়েন্টের ইমেইল (client@gmail.com)"
                value={newStoreEmail}
                onChange={(e) => setNewStoreEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs text-white"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                value={newStorePassword}
                onChange={(e) => setNewStorePassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs text-white"
              />
              <select
                value={newStorePlan}
                onChange={(e) => setNewStorePlan(e.target.value as "free" | "pro" | "enterprise")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-700 bg-neutral-900 text-xs text-white"
              >
                <option value="free">ফ্রি ট্রায়াল (Free)</option>
                <option value="pro">প্রো প্ল্যান (Pro)</option>
                <option value="enterprise">এন্টারপ্রাইজ (Enterprise)</option>
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:bg-neutral-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                >
                  তৈরি করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
