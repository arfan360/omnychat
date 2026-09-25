"use client";

import { useState, useTransition, useRef, useMemo } from "react";
import type { ProviderInfo } from "@/lib/ai/provider";

// All curated models across all providers with metadata
export interface ModelOption {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  providerLogo: string;
  badge?: string;
  badgeColor?: string;
  keyHint: string;
}

const ALL_MODELS: ModelOption[] = [
  // Google Gemini (Free & Latest)
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "লেটেস্ট ৩.৮ ফ্ল্যাশ ⚡ (Recommended)",
    badgeColor: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-3.8-pro",
    name: "Gemini 3.8 Pro",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "লেটেস্ট ৩.৮ প্রো (উচ্চ ক্ষমতা)",
    badgeColor: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-3.0-flash",
    name: "Gemini 3.0 Flash",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "৩.০ ফ্ল্যাশ",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "২.৫ ফ্ল্যাশ",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-2.0-flash",
    name: "Gemini 2.0 Flash",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "২.০ ফ্ল্যাশ (ফ্রি)",
    badgeColor: "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-1.5-pro",
    name: "Gemini 1.5 Pro",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "১.৫ প্রো",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  {
    id: "gemini-1.5-flash",
    name: "Gemini 1.5 Flash",
    providerId: "google",
    providerName: "Google Gemini",
    providerLogo: "🔵",
    badge: "১.৫ ফ্ল্যাশ",
    keyHint: "AQ.Ab… বা AIzaSy…",
  },
  // Groq (Free Tier, ultra-fast)
  {
    id: "llama-3.3-70b-versatile",
    name: "Llama 3.3 70B",
    providerId: "groq",
    providerName: "Groq",
    providerLogo: "⚡",
    badge: "১০০% ফ্রি ও দ্রুততম",
    badgeColor: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
    keyHint: "gsk_…",
  },
  {
    id: "llama-3.1-8b-instant",
    name: "Llama 3.1 8B Instant",
    providerId: "groq",
    providerName: "Groq",
    providerLogo: "⚡",
    badge: "ফ্রি লাইটওয়েট",
    keyHint: "gsk_…",
  },
  // OpenAI
  {
    id: "gpt-4o",
    name: "GPT-4o (Omni)",
    providerId: "openai",
    providerName: "OpenAI",
    providerLogo: "🟢",
    badge: "সবচেয়ে স্মার্ট",
    badgeColor: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
    keyHint: "sk-proj-… বা sk-…",
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    providerId: "openai",
    providerName: "OpenAI",
    providerLogo: "🟢",
    badge: "সাশ্রয়ী",
    keyHint: "sk-proj-… বা sk-…",
  },
  // Anthropic Claude
  {
    id: "claude-sonnet-4-6",
    name: "Claude 3.7 Sonnet",
    providerId: "anthropic",
    providerName: "Anthropic Claude",
    providerLogo: "🟠",
    badge: "কোডিং ও বাংলায় সেরা",
    badgeColor: "bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300",
    keyHint: "sk-ant-…",
  },
  {
    id: "claude-3-5-haiku-20241022",
    name: "Claude 3.5 Haiku",
    providerId: "anthropic",
    providerName: "Anthropic Claude",
    providerLogo: "🟠",
    badge: "দ্রুত Claude",
    keyHint: "sk-ant-…",
  },
  // DeepSeek
  {
    id: "deepseek-chat",
    name: "DeepSeek V3 (Chat)",
    providerId: "deepseek",
    providerName: "DeepSeek",
    providerLogo: "🐋",
    badge: "খুবই কম খরচে",
    keyHint: "sk-… (DeepSeek)",
  },
  {
    id: "deepseek-reasoner",
    name: "DeepSeek R1 (Reasoner)",
    providerId: "deepseek",
    providerName: "DeepSeek",
    providerLogo: "🐋",
    badge: "যুক্তি ও সমাধান",
    keyHint: "sk-… (DeepSeek)",
  },
  // OpenRouter
  {
    id: "openrouter/auto",
    name: "OpenRouter (যেকোনো মডেল)",
    providerId: "openrouter",
    providerName: "OpenRouter",
    providerLogo: "🌐",
    badge: "৪০০+ মডেল এক সাথে",
    keyHint: "sk-or-v1-…",
  },
];

// Client-side key detection supporting new AQ. prefix as well
function detectProviderAndModel(apiKey: string): { providerId: string; defaultModel: string } | null {
  const k = apiKey.trim();
  if (!k) return null;

  // New Google Gemini keys start with "AQ." and old ones start with "AIza"
  if (k.startsWith("AQ.") || k.startsWith("AIza")) {
    return { providerId: "google", defaultModel: "gemini-3.8-flash" };
  }
  if (k.startsWith("sk-ant-")) {
    return { providerId: "anthropic", defaultModel: "claude-sonnet-4-6" };
  }
  if (k.startsWith("sk-or-")) {
    return { providerId: "openrouter", defaultModel: "openrouter/auto" };
  }
  if (k.startsWith("sk-proj-") || k.startsWith("sk-svcacct-")) {
    return { providerId: "openai", defaultModel: "gpt-4o" };
  }
  if (k.startsWith("gsk_")) {
    return { providerId: "groq", defaultModel: "llama-3.3-70b-versatile" };
  }
  if (k.startsWith("sk-")) {
    const isDeepSeek = k.length < 50;
    return {
      providerId: isDeepSeek ? "deepseek" : "openai",
      defaultModel: isDeepSeek ? "deepseek-chat" : "gpt-4o",
    };
  }
  if (/^[a-f0-9]{32}$/i.test(k)) {
    return { providerId: "mistral", defaultModel: "mistral-large-latest" };
  }
  return null;
}

interface SmartKeyFormProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  saveProviderKey: (formData: FormData) => Promise<any>;
  providerRegistry: ProviderInfo[];
  hasExistingKey: boolean;
}

export function SmartKeyForm({ saveProviderKey, hasExistingKey }: SmartKeyFormProps) {
  const [apiKey, setApiKey] = useState("");
  const [selectedModelId, setSelectedModelId] = useState<string>("gemini-3.8-flash");
  const [showKey, setShowKey] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Auto-detection when key is typed or pasted
  const detectedInfo = useMemo(() => detectProviderAndModel(apiKey), [apiKey]);

  // Current effective model option
  const activeModel = useMemo(() => {
    return ALL_MODELS.find((m) => m.id === selectedModelId) || ALL_MODELS[0];
  }, [selectedModelId]);

  // If auto-detection finds a provider, ensure the model matches if not already matching that provider
  function handleKeyChange(value: string) {
    setApiKey(value);
    setSaved(false);
    setErrorMessage(null);
    setTestFeedback(null);
    const auto = detectProviderAndModel(value);
    if (auto) {
      // Auto-switch model to the best model for this detected key if current model is of a different provider
      const currentModelMatches = activeModel.providerId === auto.providerId;
      if (!currentModelMatches) {
        setSelectedModelId(auto.defaultModel);
      }
    }
  }

  function handleModelSelect(modelId: string) {
    setSelectedModelId(modelId);
    setSaved(false);
    setErrorMessage(null);
    setTestFeedback(null);
  }

  // Live Diagnostics Test Key function
  async function handleTestKey() {
    if (!apiKey.trim()) {
      setErrorMessage("দয়া করে টেস্ট করার জন্য API Key লিখুন বা পেস্ট করুন।");
      return;
    }

    setIsTesting(true);
    setTestFeedback(null);
    setErrorMessage(null);

    const effectiveProvider = detectedInfo?.providerId || activeModel.providerId;
    const effectiveModel = selectedModelId;

    try {
      const res = await fetch("/api/ai/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: effectiveProvider,
          model: effectiveModel,
          apiKey: apiKey.trim(),
        }),
      });

      const data = await res.json();
      setTestFeedback({
        success: data.success,
        message: data.message || (data.success ? "কী সফলভাবে যাচাই হয়েছে।" : "যাচাইকরণে ত্রুটি।"),
      });
    } catch {
      setTestFeedback({
        success: false,
        message: "নেটওয়ার্ক সমস্যার কারণে টেস্ট করা যায়নি। দয়া করে সংযোগ চেক করুন।",
      });
    } finally {
      setIsTesting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      setErrorMessage("দয়া করে আপনার API Key লিখুন বা পেস্ট করুন।");
      return;
    }

    const effectiveProvider = detectedInfo?.providerId || activeModel.providerId;
    const effectiveModel = selectedModelId;

    const fd = new FormData();
    fd.set("apiKey", apiKey.trim());
    fd.set("provider", effectiveProvider);
    fd.set("model", effectiveModel);

    startTransition(async () => {
      try {
        await saveProviderKey(fd);
        setSaved(true);
        setApiKey("");
        setErrorMessage(null);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "সংরক্ষণ করতে সমস্যা হয়েছে।";
        setErrorMessage(msg);
      }
    });
  }

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-sm">
      {/* Header */}
      <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 bg-gradient-to-r from-blue-50/50 dark:from-neutral-900 via-white dark:via-neutral-900 to-indigo-50/50 dark:to-neutral-900">
        <div className="flex items-center gap-2.5">
          <span className="text-xl">✨</span>
          <div>
            <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
              {hasExistingKey ? "AI Model ও API Key আপডেট করুন" : "AI Model ও API Key যোগ করুন"}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              শুধু কাঙ্ক্ষিত Model বেছে নিয়ে Key পেস্ট করুন — সিস্টেম বাকি সবকিছু নিজে ঠিক করে নেবে।
            </p>
          </div>
        </div>
      </div>

      <form ref={formRef} onSubmit={handleSubmit} className="p-5 space-y-5">
        {/* Step 1: Model Selection Dropdown */}
        <div>
          <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 uppercase tracking-wide mb-2">
            ১. Model নির্বাচন করুন (Select Model)
          </label>
          <div className="relative">
            <select
              value={selectedModelId}
              onChange={(e) => handleModelSelect(e.target.value)}
              className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-4 py-3 text-sm font-medium text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:focus:ring-blue-400/30 transition appearance-none cursor-pointer shadow-sm"
            >
              <optgroup label="🔵 Google Gemini (লেটেস্ট ৩.৮ ও ফ্রি টিয়ার)">
                <option value="gemini-3.8-flash">🔵 Gemini 3.8 Flash (লেটেস্ট ৩.৮, সুপার ফাস্ট ও ফ্রি - Recommended)</option>
                <option value="gemini-3.8-pro">🔵 Gemini 3.8 Pro (লেটেস্ট ৩.৮ প্রো - উচ্চ ক্ষমতা)</option>
                <option value="gemini-3.0-flash">🔵 Gemini 3.0 Flash</option>
                <option value="gemini-2.5-flash">🔵 Gemini 2.5 Flash</option>
                <option value="gemini-2.0-flash">🔵 Gemini 2.0 Flash</option>
                <option value="gemini-1.5-pro">🔵 Gemini 1.5 Pro</option>
                <option value="gemini-1.5-flash">🔵 Gemini 1.5 Flash</option>
              </optgroup>
              <optgroup label="⚡ Groq (১০০% ফ্রি ও আল্ট্রা-ফাস্ট)">
                <option value="llama-3.3-70b-versatile">⚡ Llama 3.3 70B (Groq - দ্রুততম)</option>
                <option value="llama-3.1-8b-instant">⚡ Llama 3.1 8B Instant (Groq)</option>
              </optgroup>
              <optgroup label="🟢 OpenAI (ChatGPT)">
                <option value="gpt-4o">🟢 GPT-4o (সর্বোচ্চ নির্ভুল)</option>
                <option value="gpt-4o-mini">🟢 GPT-4o Mini (সাশ্রয়ী)</option>
              </optgroup>
              <optgroup label="🟠 Anthropic Claude">
                <option value="claude-sonnet-4-6">🟠 Claude 3.7 Sonnet (বাংলায় শ্রেষ্ঠ)</option>
                <option value="claude-3-5-haiku-20241022">🟠 Claude 3.5 Haiku</option>
              </optgroup>
              <optgroup label="🐋 DeepSeek">
                <option value="deepseek-chat">🐋 DeepSeek V3 (Chat)</option>
                <option value="deepseek-reasoner">🐋 DeepSeek R1 (Reasoner)</option>
              </optgroup>
              <optgroup label="🌐 OpenRouter">
                <option value="openrouter/auto">🌐 OpenRouter (৪০০+ মডেল একসাথে)</option>
              </optgroup>
            </select>
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-neutral-400 text-xs">
              ▼
            </div>
          </div>

          {/* Active Model Indicator Card */}
          <div className="mt-2.5 rounded-xl border border-neutral-150 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/60 px-3.5 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-lg">{activeModel.providerLogo}</span>
              <div>
                <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                  {activeModel.name}
                </p>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  কোম্পানি/প্রোভাইডার: <span className="font-medium">{activeModel.providerName}</span>
                </p>
              </div>
            </div>
            {activeModel.badge && (
              <span
                className={`text-[10px] px-2.5 py-1 rounded-full font-medium ${
                  activeModel.badgeColor || "bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                }`}
              >
                {activeModel.badge}
              </span>
            )}
          </div>
        </div>

        {/* Step 2: API Key Input */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 uppercase tracking-wide">
              ২. API Key পেস্ট করুন
            </label>
            <span className="text-[11px] text-neutral-500 font-mono">
              ফরম্যাট: {activeModel.keyHint}
            </span>
          </div>

          <div className="relative">
            <input
              type={showKey ? "text" : "password"}
              name="apiKey"
              value={apiKey}
              onChange={(e) => handleKeyChange(e.target.value)}
              required
              autoComplete="new-password"
              placeholder={`আপনার ${activeModel.providerName} API Key দিন (${activeModel.keyHint})`}
              className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-4 py-3.5 pr-12 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:focus:ring-blue-400/30 transition placeholder:text-neutral-400 dark:placeholder:text-neutral-600 shadow-sm"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition text-lg"
              title={showKey ? "লুকান" : "দেখান"}
            >
              {showKey ? "🙈" : "👁️"}
            </button>
          </div>
        </div>

        {/* Auto-detected notification banner */}
        {apiKey.trim() && detectedInfo && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex items-center gap-3 animate-in fade-in duration-200">
            <span className="text-2xl">✅</span>
            <div className="flex-1">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                ✨ কী সনাক্ত হয়েছে: {ALL_MODELS.find(m => m.providerId === detectedInfo.providerId)?.providerName || detectedInfo.providerId}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                সিস্টেম স্বয়ংক্রিয়ভাবে মডেল ও প্রোভাইডার সেট করে নিয়েছে। নিচে সংরক্ষণে চাপুন।
              </p>
            </div>
          </div>
        )}

        {/* Live Diagnostics Test Feedback Banner */}
        {testFeedback && (
          <div
            className={`rounded-2xl border p-4 text-xs transition animate-fade-in ${
              testFeedback.success
                ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                : "border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span className="text-xl shrink-0">{testFeedback.success ? "✅" : "⚠️"}</span>
              <div className="space-y-1">
                <p className="font-bold text-[13px] leading-snug">{testFeedback.message}</p>
                <p className="text-[11px] opacity-80">
                  {testFeedback.success
                    ? "আপনার মডেলটি সম্পূর্ণ প্রস্তুত। নিচের সেভ বাটনে চাপ দিন।"
                    : "দয়া করে উপরের নির্দেশনাটি লক্ষ্য করুন এবং সঠিক Key বা মডেল নির্বাচন করুন।"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error message display */}
        {errorMessage && (
          <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <span>⚠️</span>
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Action Buttons: Test Key & Save Key */}
        <div className="flex flex-col sm:flex-row items-center gap-2.5">
          <button
            type="button"
            onClick={handleTestKey}
            disabled={!apiKey.trim() || isTesting || isPending}
            className="w-full sm:w-auto px-5 py-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-2xs shrink-0"
          >
            {isTesting ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>টেস্ট চলছে...</span>
              </>
            ) : (
              <>
                <span>⚡</span>
                <span>API Key টেস্ট করুন</span>
              </>
            )}
          </button>

          <button
            type="submit"
            disabled={!apiKey.trim() || isPending}
            className="flex-1 w-full rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold py-3.5 transition shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-2"
          >
            {isPending ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>সংরক্ষণ হচ্ছে...</span>
              </>
            ) : saved ? (
              <>
                <span>✅</span>
                <span>সফলভাবে সংরক্ষিত হয়েছে!</span>
              </>
            ) : (
              <>
                <span>💾</span>
                <span>{activeModel.name} Key সংরক্ষণ করুন</span>
              </>
            )}
          </button>
        </div>

        {/* Security & Free tier guidance footer */}
        <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-col sm:flex-row items-center justify-between text-[11px] text-neutral-400 dark:text-neutral-500 gap-2">
          <span>🔒 AES-256-GCM এনক্রিপশন দ্বারা নিরাপদ</span>
          <span>💡 Google Gemini ও Groq সম্পূর্ণ ফ্রি ব্যবহার করা যায়</span>
        </div>
      </form>
    </div>
  );
}
