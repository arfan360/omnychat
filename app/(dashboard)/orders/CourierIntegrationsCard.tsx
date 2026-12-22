"use client";

import { useState, useEffect, useCallback } from "react";

type LogisticsType = "courier_pathao" | "courier_steadfast" | "google_maps";

interface IntegrationSummary {
  id: string;
  type: LogisticsType;
  displayName: string;
  status: string;
  lastError: string | null;
  lastSyncedAt: string | null;
}

const META: Record<LogisticsType, { icon: string; name: string; desc: string }> = {
  courier_pathao: {
    icon: "🛵",
    name: "Pathao Courier API",
    desc: "Client ID, Secret, Username, Password ও Store ID দিয়ে ১-ক্লিক পার্সেল বুকিং ও ট্র্যাকিং।",
  },
  courier_steadfast: {
    icon: "🚚",
    name: "Steadfast Courier API",
    desc: "API Key ও Secret Key দিয়ে আসল Steadfast পার্সেল বুকিং ও ব্যালেন্স যাচাই।",
  },
  google_maps: {
    icon: "🗺️",
    name: "Google Maps / Geocoding API",
    desc: "কাস্টমারের ডেলিভারি ঠিকানা যাচাই, জেলা শনাক্তকরণ ও ম্যাপ পিন লিংক তৈরি।",
  },
};

export default function CourierIntegrationsCard() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<IntegrationSummary[]>([]);
  const [editing, setEditing] = useState<LogisticsType | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Pathao fields
  const [pClientId, setPClientId] = useState("");
  const [pClientSecret, setPClientSecret] = useState("");
  const [pUsername, setPUsername] = useState("");
  const [pPassword, setPPassword] = useState("");
  const [pStoreId, setPStoreId] = useState("");
  const [pSandbox, setPSandbox] = useState(true);

  // Steadfast fields
  const [sApiKey, setSApiKey] = useState("");
  const [sSecretKey, setSSecretKey] = useState("");

  // Google Maps field
  const [gApiKey, setGApiKey] = useState("");

  // Quick address verify tester
  const [testAddr, setTestAddr] = useState("");
  const [addrRes, setAddrRes] = useState<{ formattedAddress: string; city: string; mapUrl: string } | null>(null);
  const [testingAddr, setTestingAddr] = useState(false);

  const loadList = useCallback(async () => {
    const res = await fetch("/api/orders/integrations", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setItems(Array.isArray(json.integrations) ? json.integrations : []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/orders/integrations", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled) setItems(Array.isArray(json.integrations) ? json.integrations : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setMsg(null);

    let credentials: Record<string, unknown> = {};
    if (editing === "courier_pathao") {
      credentials = {
        clientId: pClientId.trim(),
        clientSecret: pClientSecret.trim(),
        username: pUsername.trim(),
        password: pPassword,
        storeId: Number(pStoreId || 0),
        sandbox: pSandbox,
      };
    } else if (editing === "courier_steadfast") {
      credentials = {
        apiKey: sApiKey.trim(),
        secretKey: sSecretKey.trim(),
      };
    } else if (editing === "google_maps") {
      credentials = {
        apiKey: gApiKey.trim(),
      };
    }

    try {
      const res = await fetch("/api/orders/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: editing,
          displayName: META[editing].name,
          credentials,
          verify: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({ type: "ok", text: json.verifyMessage || "API কী সফলভাবে যাচাই ও সেভ হয়েছে!" });
        setEditing(null);
      } else {
        setMsg({
          type: "err",
          text: json.verifyMessage || json.message || "API কী যাচাই ব্যর্থ হয়েছে (তথ্য সংরক্ষিত আছে)।",
        });
      }
      await loadList();
    } catch {
      setMsg({ type: "err", text: "নেটওয়ার্ক ত্রুটি হয়েছে।" });
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testAddr.trim()) return;
    setTestingAddr(true);
    setAddrRes(null);
    setMsg(null);
    try {
      const res = await fetch("/api/orders/verify-address", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: testAddr.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setAddrRes({
          formattedAddress: json.formattedAddress,
          city: json.city,
          mapUrl: json.mapUrl,
        });
      } else {
        setMsg({ type: "err", text: json.error || "ঠিকানা যাচাই করা যায়নি।" });
      }
    } finally {
      setTestingAddr(false);
    }
  };

  const connectedCount = items.filter((i) => i.status === "connected").length;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-800/60 transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5">
          <span className="text-base">🔌</span>
          <div>
            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
              কুরিয়ার ও Google Maps API সেটিংস (Pathao · Steadfast · Google Maps)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              {connectedCount}/3টি API সংযুক্ত ও এনক্রিপ্টেড — ক্লিক করে কী যোগ বা ঠিকানা যাচাই করুন
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
          {open ? "বন্ধ করুন ▲" : "খুলুন ▼"}
        </span>
      </button>

      {open && (
        <div className="p-4 pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-4">
          {msg && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs ${
                msg.type === "ok"
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
              }`}
            >
              {msg.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(["courier_pathao", "courier_steadfast", "google_maps"] as LogisticsType[]).map((t) => {
              const info = META[t];
              const existing = items.find((x) => x.type === t);
              const isOk = existing?.status === "connected";
              return (
                <div
                  key={t}
                  className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {info.icon} {info.name}
                    </p>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isOk
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : existing?.status === "error"
                          ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"
                      }`}
                    >
                      {isOk ? "সংযুক্ত" : existing?.status === "error" ? "ত্রুটি" : "অসংযুক্ত"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-snug">{info.desc}</p>
                  {existing?.lastError && (
                    <p className="text-[10px] text-red-600 dark:text-red-400 truncate" title={existing.lastError}>
                      {existing.lastError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(t);
                      setMsg(null);
                    }}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer"
                  >
                    {existing ? "API আপডেট" : "API যুক্ত করুন"}
                  </button>
                </div>
              );
            })}
          </div>

          {editing && (
            <form
              onSubmit={handleSave}
              className="rounded-xl border-2 border-blue-500/40 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {META[editing].icon} {META[editing].name} কনফিগারেশন
                </p>
                <button type="button" onClick={() => setEditing(null)} className="text-xs text-slate-500 cursor-pointer">
                  বাতিল ✕
                </button>
              </div>

              {editing === "courier_pathao" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input required value={pClientId} onChange={(e) => setPClientId(e.target.value)} placeholder="Client ID" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono" />
                  <input required type="password" value={pClientSecret} onChange={(e) => setPClientSecret(e.target.value)} placeholder="Client Secret" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono" />
                  <input required value={pUsername} onChange={(e) => setPUsername(e.target.value)} placeholder="Pathao Username / Email" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs" />
                  <input required type="password" value={pPassword} onChange={(e) => setPPassword(e.target.value)} placeholder="Pathao Password" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs" />
                  <input required type="number" value={pStoreId} onChange={(e) => setPStoreId(e.target.value)} placeholder="Store ID (যেমন 12345)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono" />
                  <label className="flex items-center gap-2 text-xs px-2">
                    <input type="checkbox" checked={pSandbox} onChange={(e) => setPSandbox(e.target.checked)} />
                    Sandbox মোড (টেস্টের জন্য)
                  </label>
                </div>
              )}

              {editing === "courier_steadfast" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input required type="password" value={sApiKey} onChange={(e) => setSApiKey(e.target.value)} placeholder="Steadfast Api-Key" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono" />
                  <input required type="password" value={sSecretKey} onChange={(e) => setSSecretKey(e.target.value)} placeholder="Steadfast Secret-Key" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono" />
                </div>
              )}

              {editing === "google_maps" && (
                <input
                  required
                  type="password"
                  value={gApiKey}
                  onChange={(e) => setGApiKey(e.target.value)}
                  placeholder="Google Maps Geocoding API Key (AIza...)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
                />
              )}

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? "যাচাই ও সেভ হচ্ছে…" : "যাচাই করে সেভ করুন"}
              </button>
            </form>
          )}

          {/* Quick Google Maps Address Checker */}
          <form onSubmit={handleVerifyAddress} className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-2">
            <p className="text-[11px] font-bold text-slate-600 dark:text-neutral-300">
              🗺️ দ্রুত ডেলিভারি ঠিকানা যাচাই (Google Maps)
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={testAddr}
                onChange={(e) => setTestAddr(e.target.value)}
                placeholder="যেমন: House 12, Road 5, Dhanmondi, Dhaka"
                className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs"
              />
              <button
                type="submit"
                disabled={testingAddr || !testAddr.trim()}
                className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {testingAddr ? "চেক হচ্ছে…" : "ঠিকানা যাচাই"}
              </button>
            </div>
            {addrRes && (
              <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  ✅ <strong>{addrRes.city}:</strong> {addrRes.formattedAddress}
                </span>
                <a href={addrRes.mapUrl} target="_blank" rel="noreferrer" className="text-blue-600 underline font-semibold shrink-0">
                  ম্যাপে দেখুন ↗
                </a>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
