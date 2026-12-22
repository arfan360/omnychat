"use client";

import { useState } from "react";

interface FilterConfig {
  trustedSenders: string[];
  ignoredSenders: string[];
  customKeywords: string[];
  autoConfirmThreshold: number;
}

interface ParserRule {
  id: string;
  senderPattern: string | null;
  bodyPattern: string;
  transactionType: string;
  fieldMappings: Record<string, string>;
  exampleSmsBody: string | null;
  createdAt: string;
}

interface Props {
  workspaceId: string;
  initialConfig: FilterConfig;
  initialRules: ParserRule[];
}

export default function SettingsClient({ workspaceId, initialConfig, initialRules }: Props) {
  const [config, setConfig] = useState<FilterConfig>(initialConfig);
  const [rules, setRules] = useState<ParserRule[]>(initialRules);

  const [newTrusted, setNewTrusted] = useState("");
  const [newIgnored, setNewIgnored] = useState("");
  const [newKeyword, setNewKeyword] = useState("");

  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function saveConfig(updated: FilterConfig) {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/sms/filter-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          ...updated,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "সেটিংস সংরক্ষণ ব্যর্থ হয়েছে");
      }

      setConfig(updated);
      setSuccessMsg("সেটিংস সফলভাবে সংরক্ষিত হয়েছে!");
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Error saving config");
    } finally {
      setSaving(false);
    }
  }

  function addTrusted() {
    if (!newTrusted.trim()) return;
    const item = newTrusted.trim();
    if (!config.trustedSenders.includes(item)) {
      const next = { ...config, trustedSenders: [...config.trustedSenders, item] };
      saveConfig(next);
    }
    setNewTrusted("");
  }

  function removeTrusted(item: string) {
    const next = { ...config, trustedSenders: config.trustedSenders.filter((s) => s !== item) };
    saveConfig(next);
  }

  function addIgnored() {
    if (!newIgnored.trim()) return;
    const item = newIgnored.trim();
    if (!config.ignoredSenders.includes(item)) {
      const next = { ...config, ignoredSenders: [...config.ignoredSenders, item] };
      saveConfig(next);
    }
    setNewIgnored("");
  }

  function removeIgnored(item: string) {
    const next = { ...config, ignoredSenders: config.ignoredSenders.filter((s) => s !== item) };
    saveConfig(next);
  }

  function addKeyword() {
    if (!newKeyword.trim()) return;
    const item = newKeyword.trim();
    if (!config.customKeywords.includes(item)) {
      const next = { ...config, customKeywords: [...config.customKeywords, item] };
      saveConfig(next);
    }
    setNewKeyword("");
  }

  function removeKeyword(item: string) {
    const next = { ...config, customKeywords: config.customKeywords.filter((s) => s !== item) };
    saveConfig(next);
  }

  async function deleteRule(ruleId: string) {
    try {
      const res = await fetch(`/api/sms/parser-rules?workspaceId=${workspaceId}&ruleId=${ruleId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete rule");
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error deleting rule");
    }
  }

  return (
    <div className="space-y-8">
      {successMsg && (
        <div className="p-3 text-xs rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Threshold Setting */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-3">
        <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
          স্বয়ংক্রিয় অনুমোদন মাত্রা (Auto-Confirm Confidence Threshold)
        </h3>
        <p className="text-xs text-neutral-500">
          পার্সার কোনো SMS থেকে এই স্কোরের চেয়ে বেশি আস্থায় তথ্য শনাক্ত করলে সেটি সরাসরি ভেরিফাইড হিসেবে সেভ হবে। এর নিচে হলে রিভিউ কিউ-তে যাবে।
        </p>
        <div className="flex items-center gap-4">
          <input
            type="range"
            min="0.5"
            max="1.0"
            step="0.05"
            value={config.autoConfirmThreshold}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              saveConfig({ ...config, autoConfirmThreshold: val });
            }}
            className="w-48"
          />
          <span className="text-xs font-bold font-mono text-neutral-900 dark:text-neutral-100">
            {Math.round(config.autoConfirmThreshold * 100)}%
          </span>
        </div>
      </div>

      {/* Trusted Senders */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            বিশ্বস্ত প্রেরক তালিকা (Trusted Business Senders)
          </h3>
          <p className="text-xs text-neutral-500">
            এই নাম বা নম্বরগুলোর SMS সরাসরি ব্যবসা হিসেবে অগ্রাধিকার পাবে (যেমন: bKash, NAGAD, CityBank, Steadfast, RedX)।
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.trustedSenders.map((sender) => (
            <span
              key={sender}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
            >
              {sender}
              <button
                type="button"
                onClick={() => removeTrusted(sender)}
                className="hover:text-red-500 text-[11px]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>

        <div className="flex gap-2 max-w-sm">
          <input
            type="text"
            placeholder="নতুন প্রেরক (যেমন: BKASH, DBBL)"
            value={newTrusted}
            onChange={(e) => setNewTrusted(e.target.value)}
            className="flex-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-1.5 text-xs text-neutral-900 dark:text-neutral-100"
          />
          <button
            type="button"
            onClick={addTrusted}
            disabled={saving}
            className="px-3 py-1.5 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-lg text-xs font-semibold hover:opacity-90 transition disabled:opacity-50"
          >
            যোগ করুন
          </button>
        </div>
      </div>

      {/* Ignored Senders */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            উপেক্ষিত প্রেরক (Ignored Personal / Spam Senders)
          </h3>
          <p className="text-xs text-neutral-500">
            এই নম্বর বা প্রেরকদের SMS সার্ভারে কখনো সেভ বা প্রসেস হবে না (সম্পূর্ণ ব্যক্তিগত সুরক্ষা)।
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.ignoredSenders.map((sender) => (
            <span
              key={sender}
              className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-3 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              {sender}
              <button
                type="button"
                onClick={() => removeIgnored(sender)}
                className="hover:text-red-500 text-[11px]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>

        <div className="flex gap-2 max-w-sm">
          <input
            type="text"
            placeholder="নম্বর বা নাম (যেমন: +88017..., GP)"
            value={newIgnored}
            onChange={(e) => setNewIgnored(e.target.value)}
            className="flex-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-1.5 text-xs text-neutral-900 dark:text-neutral-100"
          />
          <button
            type="button"
            onClick={addIgnored}
            disabled={saving}
            className="px-3 py-1.5 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-lg text-xs font-semibold hover:opacity-90 transition disabled:opacity-50"
          >
            যোগ করুন
          </button>
        </div>
      </div>

      {/* Custom Keywords */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            কাস্টম কি-ওয়ার্ড (Custom Business Keywords)
          </h3>
          <p className="text-xs text-neutral-500">
            আপনার ব্যবসার বিশেষ শব্দ যা দেখলে সিস্টেম এটিকে ব্যবসায়িক SMS বলে বিবেচনা করবে।
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.customKeywords.map((kw) => (
            <span
              key={kw}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-3 py-1 text-xs font-medium text-blue-800 dark:text-blue-300"
            >
              {kw}
              <button
                type="button"
                onClick={() => removeKeyword(kw)}
                className="hover:text-red-500 text-[11px]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>

        <div className="flex gap-2 max-w-sm">
          <input
            type="text"
            placeholder="কি-ওয়ার্ড (যেমন: চালান, অগ্রিম)"
            value={newKeyword}
            onChange={(e) => setNewKeyword(e.target.value)}
            className="flex-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-1.5 text-xs text-neutral-900 dark:text-neutral-100"
          />
          <button
            type="button"
            onClick={addKeyword}
            disabled={saving}
            className="px-3 py-1.5 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-lg text-xs font-semibold hover:opacity-90 transition disabled:opacity-50"
          >
            যোগ করুন
          </button>
        </div>
      </div>

      {/* Saved Parser Rules */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            সংরক্ষিত পার্সিং রুলস (Saved Parser Rules)
          </h3>
          <p className="text-xs text-neutral-500">
            পূর্বে ব্যবহারকারীর সংশোধন বা কাস্টম প্যাটার্ন থেকে শেখা রুলসমূহ:
          </p>
        </div>

        {rules.length === 0 ? (
          <p className="text-xs text-neutral-400 py-2">এখনো কোনো কাস্টম রুল সেভ করা হয়নি।</p>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {rules.map((rule) => (
              <div key={rule.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
                    <span className="rounded bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 font-mono">
                      {rule.transactionType}
                    </span>
                    {rule.senderPattern && (
                      <span className="text-neutral-500">প্রেরক: {rule.senderPattern}</span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                    প্যাটার্ন: {rule.bodyPattern}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteRule(rule.id)}
                  className="text-red-500 hover:text-red-700 text-xs font-medium"
                >
                  মুছে ফেলুন
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
