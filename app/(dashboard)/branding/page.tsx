"use client";

import { useState, useEffect } from "react";

export default function BrandingPage() {
  const [brandName, setBrandName] = useState("Omnichat");
  const [primaryColor, setPrimaryColor] = useState("#0f172a");
  const [logoUrl, setLogoUrl] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?");
  const [widgetPosition, setWidgetPosition] = useState<"bottom-right" | "bottom-left">("bottom-right");
  const [showPoweredBy, setShowPoweredBy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/branding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.branding) return;
        setBrandName(d.branding.brandName || "Omnichat");
        setPrimaryColor(d.branding.primaryColor || "#0f172a");
        setLogoUrl(d.branding.logoUrl || "");
        setWelcomeMessage(d.branding.welcomeMessage || "আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?");
        setWidgetPosition(d.branding.widgetPosition === "bottom-left" ? "bottom-left" : "bottom-right");
        setShowPoweredBy(d.branding.showPoweredBy !== false);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/branding", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName,
          primaryColor,
          logoUrl: logoUrl.trim() || null,
          welcomeMessage,
          widgetPosition,
          showPoweredBy,
        }),
      });
      if (res.ok) setMsg("হোয়াইট-লেবেল ব্র্যান্ডিং সফলভাবে সংরক্ষণ হয়েছে।");
      else setMsg("সংরক্ষণ করতে সমস্যা হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <div className="border-b border-slate-200 dark:border-neutral-800 pb-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          হোয়াইট-লেবেল ব্র্যান্ডিং
        </h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
          আপনার ওয়েবসাইটের লাইভ চ্যাট উইজেটে নিজস্ব ব্র্যান্ডের নাম, রঙ, লোগো ও স্বাগত বার্তা সেট করুন।
        </p>
      </div>

      {msg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={(e) => void handleSave(e)} className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">ব্র্যান্ড / দোকানের নাম</label>
            <input required value={brandName} onChange={(e) => setBrandName(e.target.value)} className="w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2 text-sm" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">প্রাইমারি রঙ</label>
              <div className="flex items-center gap-2">
                <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-10 h-10 rounded-lg border border-slate-200 cursor-pointer" />
                <input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="flex-1 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs font-mono" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">উইজেট অবস্থান</label>
              <select value={widgetPosition} onChange={(e) => setWidgetPosition(e.target.value as "bottom-right" | "bottom-left")} className="w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-3 py-2.5 text-xs">
                <option value="bottom-right">নিচে ডানে (Bottom Right)</option>
                <option value="bottom-left">নিচে বামে (Bottom Left)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">লোগো URL (ঐচ্ছিক)</label>
            <input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://yourstore.com/logo.png" className="w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2 text-xs" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">স্বাগত বার্তা</label>
            <textarea required rows={2} value={welcomeMessage} onChange={(e) => setWelcomeMessage(e.target.value)} className="w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2 text-xs" />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-neutral-300 cursor-pointer">
            <input type="checkbox" checked={showPoweredBy} onChange={(e) => setShowPoweredBy(e.target.checked)} className="rounded" />
            <span>উইজেটের নিচে &quot;Powered by Omnichat&quot; দেখান</span>
          </label>

          <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
            {saving ? "সংরক্ষণ হচ্ছে…" : "ব্র্যান্ডিং সেভ করুন"}
          </button>
        </form>

        {/* Live Mini Widget Preview */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950 p-5 flex flex-col items-center">
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-4">লাইভ প্রিভিউ</p>
          <div className="w-72 rounded-2xl overflow-hidden border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg">
            <div className="p-4 text-white flex items-center gap-2.5" style={{ backgroundColor: primaryColor }}>
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="" className="w-8 h-8 rounded-full object-cover bg-white/20" />
              ) : (
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-sm">
                  {brandName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-sm font-bold leading-tight">{brandName}</p>
                <p className="text-[10px] opacity-80">সক্রিয় সহায়তা</p>
              </div>
            </div>
            <div className="p-4 space-y-3 min-h-[140px]">
              <div className="rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-neutral-800 px-3.5 py-2.5 text-xs text-slate-800 dark:text-neutral-100">
                {welcomeMessage}
              </div>
            </div>
            {showPoweredBy && (
              <div className="py-2 text-center text-[10px] text-slate-400 border-t border-slate-100 dark:border-neutral-800">
                Powered by Omnichat
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-3">
            অবস্থান: {widgetPosition === "bottom-right" ? "নিচে ডানে" : "নিচে বামে"}
          </p>
        </div>
      </div>
    </div>
  );
}
