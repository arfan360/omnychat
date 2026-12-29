"use client";

import { useState, useTransition, useRef, useMemo } from "react";
import type { ProviderInfo } from "@/lib/ai/provider";

interface ModelOption {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  badge?: string;
}

const ALL_MODELS: ModelOption[] = [
  // Google Gemini
  { id: "gemini-flash-lite-latest", name: "Gemini Flash Lite (Recommended)", providerId: "google", providerName: "Google Gemini", badge: "দ্রুত ও ফ্রি" },
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", providerId: "google", providerName: "Google Gemini", badge: "ফ্রি টিয়ার" },
  { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", providerId: "google", providerName: "Google Gemini", badge: "ফ্রি" },
  { id: "gemini-1.5-pro", name: "Gemini 1.5 Pro", providerId: "google", providerName: "Google Gemini" },
  // Groq (Free Tier)
  { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B", providerId: "groq", providerName: "Groq", badge: "ফ্রি ও দ্রুততম" },
  { id: "llama-3.1-8b-instant", name: "Llama 3.1 8B Instant", providerId: "groq", providerName: "Groq", badge: "ফ্রি লাইট" },
  // OpenAI (ChatGPT)
  { id: "gpt-4o-mini", name: "GPT-4o Mini", providerId: "openai", providerName: "OpenAI (ChatGPT)", badge: "সাশ্রয়ী" },
  { id: "gpt-4o", name: "GPT-4o", providerId: "openai", providerName: "OpenAI (ChatGPT)", badge: "উচ্চ নির্ভুলতা" },
  // Anthropic (Claude)
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", providerId: "anthropic", providerName: "Anthropic (Claude)", badge: "বাংলায় সেরা" },
  { id: "claude-3-5-haiku-20241022", name: "Claude 3.5 Haiku", providerId: "anthropic", providerName: "Anthropic (Claude)", badge: "দ্রুত" },
  // DeepSeek
  { id: "deepseek-chat", name: "DeepSeek V3", providerId: "deepseek", providerName: "DeepSeek", badge: "সাশ্রয়ী" },
  { id: "deepseek-reasoner", name: "DeepSeek R1", providerId: "deepseek", providerName: "DeepSeek" },
  // OpenRouter
  { id: "openrouter/auto", name: "OpenRouter Auto (400+ মডেল)", providerId: "openrouter", providerName: "OpenRouter" },
  // Mistral
  { id: "mistral-large-latest", name: "Mistral Large", providerId: "mistral", providerName: "Mistral AI" },
  // Cohere
  { id: "command-r-plus", name: "Command R+", providerId: "cohere", providerName: "Cohere" },
];

/**
 * Single-box API Key provider auto-detector.
 * Matches Anthropic, Google Gemini, OpenAI (ChatGPT), Groq, OpenRouter, DeepSeek, Mistral.
 */
function detectProviderAndModel(apiKey: string): {
  providerId: string;
  providerName: string;
  defaultModel: string;
  confidence: string;
} | null {
  const k = apiKey.trim();
  if (!k) return null;

  if (k.startsWith("sk-ant-")) {
    return { providerId: "anthropic", providerName: "Anthropic (Claude)", defaultModel: "claude-sonnet-4-6", confidence: "নিশ্চিত শনাক্ত" };
  }
  if (k.startsWith("AIza") || k.startsWith("AQ.")) {
    return { providerId: "google", providerName: "Google Gemini", defaultModel: "gemini-flash-lite-latest", confidence: "নিশ্চিত শনাক্ত" };
  }
  if (k.startsWith("sk-or-")) {
    return { providerId: "openrouter", providerName: "OpenRouter", defaultModel: "openrouter/auto", confidence: "নিশ্চিত শনাক্ত" };
  }
  if (k.startsWith("sk-proj-") || k.startsWith("sk-svcacct-")) {
    return { providerId: "openai", providerName: "OpenAI (ChatGPT)", defaultModel: "gpt-4o-mini", confidence: "নিশ্চিত শনাক্ত" };
  }
  if (k.startsWith("gsk_")) {
    return { providerId: "groq", providerName: "Groq (Free Ultra-fast)", defaultModel: "llama-3.3-70b-versatile", confidence: "নিশ্চিত শনাক্ত" };
  }
  if (k.startsWith("sk-")) {
    const isDeepSeek = k.length < 50;
    return isDeepSeek
      ? { providerId: "deepseek", providerName: "DeepSeek", defaultModel: "deepseek-chat", confidence: "ফরম্যাট অনুযায়ী শনাক্ত" }
      : { providerId: "openai", providerName: "OpenAI (ChatGPT)", defaultModel: "gpt-4o-mini", confidence: "ফরম্যাট অনুযায়ী শনাক্ত" };
  }
  if (/^[a-f0-9]{32}$/i.test(k)) {
    return { providerId: "mistral", providerName: "Mistral AI", defaultModel: "mistral-large-latest", confidence: "ফরম্যাট অনুযায়ী শনাক্ত" };
  }
  if (k.startsWith("co_") || (k.length === 40 && /^[A-Za-z0-9]+$/.test(k))) {
    return { providerId: "cohere", providerName: "Cohere", defaultModel: "command-r-plus", confidence: "ফরম্যাট অনুযায়ী শনাক্ত" };
  }
  return null;
}

interface SmartKeyFormProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  saveProviderKey: (formData: FormData) => Promise<any>;
  providerRegistry: ProviderInfo[];
  hasExistingKey: boolean;
}

export function SmartKeyForm({ saveProviderKey, providerRegistry, hasExistingKey }: SmartKeyFormProps) {
  const [apiKey, setApiKey] = useState("");
  const [selectedModelId, setSelectedModelId] = useState<string>("gemini-flash-lite-latest");
  const [showKey, setShowKey] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const detectedInfo = useMemo(() => detectProviderAndModel(apiKey), [apiKey]);
  const activeModel = useMemo(
    () => ALL_MODELS.find((m) => m.id === selectedModelId) || ALL_MODELS[0],
    [selectedModelId]
  );

  // Filter models to prioritize detected provider when a key is pasted
  const visibleModels = useMemo(() => {
    if (!detectedInfo) return ALL_MODELS;
    const matching = ALL_MODELS.filter((m) => m.providerId === detectedInfo.providerId);
    return matching.length > 0 ? matching : ALL_MODELS;
  }, [detectedInfo]);

  function handleKeyChange(value: string) {
    setApiKey(value);
    setSaved(false);
    setErrorMessage(null);
    setTestFeedback(null);
    const auto = detectProviderAndModel(value);
    if (auto && activeModel.providerId !== auto.providerId) {
      setSelectedModelId(auto.defaultModel);
    }
  }

  async function handleTestKey() {
    if (!apiKey.trim()) {
      setErrorMessage("টেস্ট করার জন্য একটি API Key পেস্ট করুন।");
      return;
    }
    setIsTesting(true);
    setTestFeedback(null);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/ai/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: detectedInfo?.providerId || activeModel.providerId,
          model: selectedModelId,
          apiKey: apiKey.trim(),
        }),
      });
      const data = await res.json();
      setTestFeedback({
        success: Boolean(data.success),
        message: data.message || (data.success ? "API Key সফলভাবে যাচাই হয়েছে।" : "যাচাইকরণে ত্রুটি।"),
      });
    } catch {
      setTestFeedback({
        success: false,
        message: "নেটওয়ার্ক সমস্যার কারণে টেস্ট করা যায়নি।",
      });
    } finally {
      setIsTesting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      setErrorMessage("দয়া করে আপনার API Key পেস্ট করুন।");
      return;
    }
    const fd = new FormData();
    fd.set("apiKey", apiKey.trim());
    fd.set("provider", detectedInfo?.providerId || activeModel.providerId);
    fd.set("model", selectedModelId);

    startTransition(async () => {
      try {
        await saveProviderKey(fd);
        setSaved(true);
        setApiKey("");
        setErrorMessage(null);
        setTestFeedback(null);
      } catch (err: unknown) {
        setErrorMessage(err instanceof Error ? err.message : "সংরক্ষণ করতে সমস্যা হয়েছে।");
      }
    });
  }

  async function handlePasteAndDetect() {
    setErrorMessage(null);
    setTestFeedback(null);
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setErrorMessage("ক্লিপবোর্ড খালি — আগে API Key কপি করুন।");
        return;
      }
      handleKeyChange(clip);
      const auto = detectProviderAndModel(clip);
      if (auto) {
        setTestFeedback({
          success: true,
          message: `✅ ${auto.providerName} শনাক্ত হয়েছে! এখন "+ সংরক্ষণ করুন" চাপুন।`,
        });
      }
    } catch {
      setErrorMessage("ক্লিপবোর্ড পড়ার অনুমতি পাওয়া যায়নি — বক্সে Ctrl+V করে পেস্ট করুন।");
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center text-lg shrink-0">
            🔑
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {hasExistingKey ? "ব্যাকআপ API Key যোগ করুন" : "১-ক্লিকে AI API Key যুক্ত করুন"}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              কপি → পেস্ট → কানেক্ট (প্রোভাইডার নিজেই চিনে নেবে)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handlePasteAndDetect()}
          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition shadow-xs"
        >
          📋 পেস্ট ও অটো-শনাক্ত
        </button>
      </div>

      <form ref={formRef} onSubmit={handleSubmit} className="p-5 space-y-4">
        {/* Step 1: Single Smart API Key Box */}
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-neutral-300 mb-1.5">
            ① API Key পেস্ট করুন
          </label>
          <div className="relative">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => handleKeyChange(e.target.value)}
              placeholder="sk-ant-… / AIza… / AQ.… / sk-proj-… / gsk_…"
              autoComplete="off"
              className="w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-4 py-3 pr-20 text-sm font-mono text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-neutral-200 cursor-pointer"
            >
              {showKey ? "লুকান" : "দেখুন"}
            </button>
          </div>
          {providerRegistry.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400 mr-0.5">
                সরাসরি Key আনুন:
              </span>
              {providerRegistry.map((p) => (
                <a
                  key={p.id}
                  href={p.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:border-blue-400 dark:hover:border-blue-500 text-[11px] font-semibold text-slate-700 dark:text-neutral-200 transition"
                >
                  <span>{p.logo}</span>
                  <span>{p.name.split(" (")[0]}</span>
                  <span className="text-blue-600 dark:text-blue-400">↗</span>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Instant Auto-Detection Banner */}
        {apiKey.trim() && detectedInfo && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div>
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  স্বয়ংক্রিয়ভাবে শনাক্ত হয়েছে: {detectedInfo.providerName}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  {detectedInfo.confidence} — ডিফল্ট মডেল স্বয়ংক্রিয়ভাবে নির্বাচিত হয়েছে।
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-200/70 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 shrink-0">
              {detectedInfo.providerId}
            </span>
          </div>
        )}

        {apiKey.trim() && !detectedInfo && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            এই কী-এর ফরম্যাট অটো-শনাক্ত হয়নি — নিচের তালিকা থেকে প্রোভাইডার/মডেলটি নির্বাচন করে সেভ করুন।
          </div>
        )}

        {/* Step 2: Optional Model Selection (Auto-filtered to detected provider) */}
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-neutral-300 mb-1.5">
            ② মডেল (অটো-নির্বাচিত)
          </label>
          <select
            value={selectedModelId}
            onChange={(e) => {
              setSelectedModelId(e.target.value);
              setSaved(false);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-4 py-2.5 text-sm font-medium text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
          >
            {visibleModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.providerName} — {m.name}{m.badge ? ` (${m.badge})` : ""}
              </option>
            ))}
          </select>
        </div>

        {/* Feedback */}
        {testFeedback && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
              testFeedback.success
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300"
            }`}
          >
            {testFeedback.message}
          </div>
        )}

        {errorMessage && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {saved && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            API Key এনক্রিপ্ট করে নিরাপদে সংরক্ষণ করা হয়েছে। নিচের তালিকায় যুক্ত হয়েছে।
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={isTesting || !apiKey.trim()}
            onClick={() => void handleTestKey()}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-slate-50 dark:hover:bg-neutral-700 text-xs font-semibold text-slate-800 dark:text-neutral-200 disabled:opacity-50 cursor-pointer transition"
          >
            {isTesting ? "যাচাই হচ্ছে…" : "কী যাচাই করুন"}
          </button>
          <button
            type="submit"
            disabled={isPending || !apiKey.trim()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold disabled:opacity-50 cursor-pointer transition"
          >
            {isPending ? "সংরক্ষণ হচ্ছে…" : "+ সংরক্ষণ করুন"}
          </button>
        </div>
      </form>
    </div>
  );
}
