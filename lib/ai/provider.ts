import { generateText, tool as aiTool, type ModelMessage } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createCohere } from "@ai-sdk/cohere";
import { db } from "@/db";
import { aiProviderKeys } from "@/db/schema.ai";
import { and, eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { z } from "zod";

export type AiProviderName =
  | "anthropic"
  | "openai"
  | "google"
  | "groq"
  | "mistral"
  | "cohere"
  | "deepseek"
  | "together"
  | "openrouter";

export interface AiToolSpec {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
}

export interface CompletionRequest {
  systemPrompt: string;
  history: ModelMessage[];
  tools?: AiToolSpec[];
  maxTokens?: number;
}

export interface CompletionResult {
  text: string;
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>;
}

// ─── Provider Meta-info (used by UI & auto-detection) ─────────────────────────

export interface ProviderInfo {
  id: AiProviderName;
  name: string;
  logo: string; // emoji
  color: string; // tailwind text color class
  defaultModel: string;
  models: string[];
  keyPrefixes: string[]; // for auto-detection
  keyPlaceholder: string;
  docsUrl: string;
}

export const PROVIDER_REGISTRY: ProviderInfo[] = [
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    logo: "🟠",
    color: "text-orange-600",
    defaultModel: "claude-sonnet-4-6",
    models: [
      "claude-opus-4-5",
      "claude-sonnet-4-6",
      "claude-haiku-4-5",
      "claude-3-7-sonnet-20250219",
      "claude-3-5-haiku-20241022",
    ],
    keyPrefixes: ["sk-ant-"],
    keyPlaceholder: "sk-ant-api03-…",
    docsUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "openai",
    name: "OpenAI (GPT)",
    logo: "🟢",
    color: "text-emerald-600",
    defaultModel: "gpt-4o",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo", "o1-mini", "o1-preview"],
    keyPrefixes: ["sk-proj-", "sk-svcacct-"],
    keyPlaceholder: "sk-proj-…",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "google",
    name: "Google Gemini",
    logo: "🔵",
    color: "text-blue-600",
    defaultModel: "gemini-flash-lite-latest",
    models: [
      "gemini-flash-lite-latest",
      "gemini-3.5-flash-lite",
      "gemini-flash-latest",
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-3.7-flash",
      "gemini-3.6-flash",
    ],
    keyPrefixes: ["AQ.", "AIza"],
    keyPlaceholder: "AQ.Ab… / AIzaSy…",
    docsUrl: "https://aistudio.google.com/app/apikey",
  },
  {
    id: "groq",
    name: "Groq (Ultra-fast)",
    logo: "⚡",
    color: "text-yellow-600",
    defaultModel: "llama-3.3-70b-versatile",
    models: [
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
      "mixtral-8x7b-32768",
      "gemma2-9b-it",
      "llama-3.1-70b-versatile",
    ],
    keyPrefixes: ["gsk_"],
    keyPlaceholder: "gsk_…",
    docsUrl: "https://console.groq.com/keys",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    logo: "🌊",
    color: "text-indigo-600",
    defaultModel: "mistral-large-latest",
    models: [
      "mistral-large-latest",
      "mistral-medium-latest",
      "mistral-small-latest",
      "open-mistral-7b",
      "open-mixtral-8x7b",
    ],
    keyPrefixes: [""],
    keyPlaceholder: "Mistral API key…",
    docsUrl: "https://console.mistral.ai/api-keys/",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    logo: "🐋",
    color: "text-cyan-600",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    keyPrefixes: ["sk-"],
    keyPlaceholder: "sk-… (DeepSeek)",
    docsUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "together",
    name: "Together AI",
    logo: "🤝",
    color: "text-purple-600",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    models: [
      "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      "meta-llama/Llama-3.1-8B-Instruct-Turbo",
      "mistralai/Mixtral-8x7B-Instruct-v0.1",
      "Qwen/Qwen2.5-72B-Instruct-Turbo",
    ],
    keyPrefixes: [],
    keyPlaceholder: "Together AI key…",
    docsUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "openrouter",
    name: "OpenRouter (400+ models)",
    logo: "🌐",
    color: "text-violet-600",
    defaultModel: "anthropic/claude-sonnet-4-6",
    models: [
      "anthropic/claude-sonnet-4-6",
      "openai/gpt-4o",
      "google/gemini-2.0-flash",
      "meta-llama/llama-3.3-70b-instruct",
      "deepseek/deepseek-chat",
    ],
    keyPrefixes: ["sk-or-"],
    keyPlaceholder: "sk-or-v1-…",
    docsUrl: "https://openrouter.ai/settings/keys",
  },
];

/**
 * Auto-detects which provider an API key belongs to based on its prefix.
 * Returns the best match or null if unknown.
 */
export function detectProviderFromKey(apiKey: string): ProviderInfo | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;

  // Priority-ordered exact prefix matches
  if (trimmed.startsWith("sk-ant-")) return PROVIDER_REGISTRY.find((p) => p.id === "anthropic")!;
  if (trimmed.startsWith("sk-or-")) return PROVIDER_REGISTRY.find((p) => p.id === "openrouter")!;
  if (trimmed.startsWith("sk-proj-") || trimmed.startsWith("sk-svcacct-")) return PROVIDER_REGISTRY.find((p) => p.id === "openai")!;
  if (trimmed.startsWith("AIza") || trimmed.startsWith("AQ.")) return PROVIDER_REGISTRY.find((p) => p.id === "google")!;
  if (trimmed.startsWith("gsk_")) return PROVIDER_REGISTRY.find((p) => p.id === "groq")!;

  // Length-based / pattern heuristics for ambiguous "sk-" keys
  if (trimmed.startsWith("sk-")) {
    // DeepSeek keys are typically shorter than OpenAI project keys
    if (trimmed.length < 50) return PROVIDER_REGISTRY.find((p) => p.id === "deepseek")!;
    return PROVIDER_REGISTRY.find((p) => p.id === "openai")!;
  }

  // 32 hex chars → Mistral or Together (both use similar format)
  if (/^[a-f0-9]{32}$/i.test(trimmed)) return PROVIDER_REGISTRY.find((p) => p.id === "mistral")!;

  return null;
}

// ─── Runtime key loading ───────────────────────────────────────────────────────

export async function getWorkspaceProviderKey(
  workspaceId: string
): Promise<{ provider: AiProviderName; apiKey: string; model?: string } | null> {
  const [row] = await db
    .select({
      provider: aiProviderKeys.provider,
      encryptedKey: aiProviderKeys.encryptedKey,
      keyIv: aiProviderKeys.keyIv,
      keyTag: aiProviderKeys.keyTag,
      label: aiProviderKeys.label,
    })
    .from(aiProviderKeys)
    .where(and(eq(aiProviderKeys.workspaceId, workspaceId), eq(aiProviderKeys.isActive, true)))
    .limit(1);

  if (!row) return null;

  try {
    const apiKey = decryptSecret({ ciphertext: row.encryptedKey, iv: row.keyIv, tag: row.keyTag });
    // label stores "provider:model" or just provider name
    const [, model] = row.label.includes(":") ? row.label.split(":") : [null, undefined];
    return { provider: row.provider as AiProviderName, apiKey, model };
  } catch (err) {
    console.error(`[AI Provider] Decryption failed for workspace ${workspaceId}:`, err);
    return null;
  }
}

// ─── Model resolution ─────────────────────────────────────────────────────────

export async function completeForWorkspace(
  workspaceId: string,
  req: CompletionRequest
): Promise<CompletionResult> {
  let keyRecord = await getWorkspaceProviderKey(workspaceId);
  if (!keyRecord) {
    const systemGeminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const systemOpenAiKey = process.env.OPENAI_API_KEY;
    const systemGroqKey = process.env.GROQ_API_KEY;

    if (systemGeminiKey) {
      keyRecord = { provider: "google", apiKey: systemGeminiKey, model: "gemini-2.5-flash" };
    } else if (systemOpenAiKey) {
      keyRecord = { provider: "openai", apiKey: systemOpenAiKey, model: "gpt-4o-mini" };
    } else if (systemGroqKey) {
      keyRecord = { provider: "groq", apiKey: systemGroqKey, model: "llama-3.3-70b-versatile" };
    } else {
      throw new Error(
        `Workspace ${workspaceId} has no active AI provider key configured. ` +
          `Add one under Settings → AI Provider before enabling AI replies.`
      );
    }
  }

  const providerInfo = PROVIDER_REGISTRY.find((p) => p.id === keyRecord.provider);
  const modelId = keyRecord.model ?? providerInfo?.defaultModel ?? "gpt-4o";

  const tools = req.tools
    ? Object.fromEntries(
        req.tools.map((t) => [
          t.name,
          aiTool({ description: t.description, inputSchema: t.parameters }),
        ])
      )
    : undefined;

  const modelsToTry: string[] = [];
  if (modelId) modelsToTry.push(modelId);
  
  if (keyRecord.provider === "google") {
    const googleFallbacks = [
      "gemini-flash-lite-latest",
      "gemini-3.5-flash-lite",
      "gemini-flash-latest",
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-3.7-flash",
      "gemini-3.6-flash",
    ];
    for (const fb of googleFallbacks) {
      if (!modelsToTry.includes(fb)) modelsToTry.push(fb);
    }
  } else if (keyRecord.provider === "openai") {
    const openaiFallbacks = ["gpt-4o-mini", "gpt-4o", "gpt-3.5-turbo"];
    for (const fb of openaiFallbacks) {
      if (!modelsToTry.includes(fb)) modelsToTry.push(fb);
    }
  } else if (keyRecord.provider === "groq") {
    const groqFallbacks = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"];
    for (const fb of groqFallbacks) {
      if (!modelsToTry.includes(fb)) modelsToTry.push(fb);
    }
  } else if (keyRecord.provider === "anthropic") {
    const anthropicFallbacks = ["claude-3-7-sonnet-20250219", "claude-3-5-haiku-20241022", "claude-sonnet-4-6"];
    for (const fb of anthropicFallbacks) {
      if (!modelsToTry.includes(fb)) modelsToTry.push(fb);
    }
  }

  let lastError: unknown;
  for (const currentModelId of modelsToTry) {
    try {
      const model = resolveModel(keyRecord.provider, keyRecord.apiKey, currentModelId);
      const result = await generateText({
        model,
        system: req.systemPrompt,
        messages: req.history,
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
        maxRetries: 0,
      });

      let replyText = result.text.trim();

      // If text is empty but tool was called, produce a helpful conversational response
      if (!replyText && result.toolCalls && result.toolCalls.length > 0) {
        try {
          const followUp = await generateText({
            model,
            system: req.systemPrompt,
            messages: [
              ...req.history,
              { role: "user", content: "অনুগ্রহ করে কাস্টমারের প্রশ্নের একটি পূর্ণাঙ্গ ও সহায়ক উত্তর দিন।" },
            ],
            maxOutputTokens: 1000,
          });
          replyText = followUp.text.trim();
        } catch {
          replyText = "আমি আপনার অনুরোধটি পর্যালোচনা করছি। কিছুক্ষণ পর আবার চেষ্টা করুন।";
        }
      }

      return {
        text: replyText,
        toolCalls: (result.toolCalls ?? []).map((c) => ({
          name: c.toolName,
          arguments: (c as { input?: Record<string, unknown> }).input ?? {},
        })),
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const errRecord = (err && typeof err === "object") ? (err as Record<string, unknown>) : null;
      const errStr = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const causeRecord = (errRecord?.cause && typeof errRecord.cause === "object") ? (errRecord.cause as Record<string, unknown>) : null;
      const dataRecord = (errRecord?.data && typeof errRecord.data === "object") ? (errRecord.data as Record<string, unknown>) : null;
      const dataErrorRecord = (dataRecord?.error && typeof dataRecord.error === "object") ? (dataRecord.error as Record<string, unknown>) : null;

      const statusCode = (errRecord?.statusCode || errRecord?.status || dataErrorRecord?.code || causeRecord?.status) as number | undefined;
      const isQuotaOrNotFound =
        statusCode === 429 ||
        statusCode === 404 ||
        errStr.includes("429") ||
        errStr.includes("quota") ||
        errStr.includes("404") ||
        errStr.includes("not_found") ||
        errStr.includes("resource_exhausted") ||
        errStr.includes("no longer available") ||
        errStr.includes("rate limit") ||
        errStr.includes("exceeded your current quota") ||
        errStr.includes("insufficient_quota");

      if (isQuotaOrNotFound && currentModelId !== modelsToTry[modelsToTry.length - 1]) {
        console.warn(`[AI Provider] ${currentModelId} failed (${errStr.slice(0, 100)}), auto-falling back to next model...`);
        continue;
      }
    }
  }

  // Multi-tier Fallback: If user's key exhausted daily limit/quota, try system backup key if present
  const systemGeminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const systemOpenAiKey = process.env.OPENAI_API_KEY;
  const systemGroqKey = process.env.GROQ_API_KEY;

  if (systemGeminiKey || systemOpenAiKey || systemGroqKey) {
    try {
      const fallbackProvider: AiProviderName = systemGeminiKey ? "google" : systemOpenAiKey ? "openai" : "groq";
      const fallbackKey = systemGeminiKey || systemOpenAiKey || systemGroqKey || "";
      const fallbackModel = systemGeminiKey ? "gemini-2.5-flash" : systemOpenAiKey ? "gpt-4o-mini" : "llama-3.3-70b-versatile";
      
      const model = resolveModel(fallbackProvider, fallbackKey, fallbackModel);
      const result = await generateText({
        model,
        system: req.systemPrompt,
        messages: req.history,
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
      });

      return {
        text: result.text.trim(),
        toolCalls: (result.toolCalls ?? []).map((c) => ({
          name: c.toolName,
          arguments: (c as { input?: Record<string, unknown> }).input ?? {},
        })),
      };
    } catch (sysErr) {
      console.warn("[AI Provider] System fallback attempt failed:", sysErr);
    }
  }

  // Graceful Anti-Lockout Response: If all keys/quotas are exhausted, never leave the customer stuck
  console.error("[AI Provider] All models and keys failed. Returning polite standby shopkeeper response. Last error:", lastError);
  return {
    text: "জি ভাইয়া, আপনার মেসেজটি পেয়েছি। এই মুহূর্তে আমাদের সিস্টেমে সামান্য কাজ চলছে। আপনি আপনার প্রশ্ন বা কি পণ্য লাগবে তা লিখে রাখুন, আমাদের টিম খুব দ্রুতই আপনাকে সরাসরি রিপ্লাই দিচ্ছে। অথবা সরাসরি কথা বলতে আমাদের হটলাইন নম্বরে কল করতে পারেন। ধন্যবাদ!",
    toolCalls: [],
  };
}

function resolveModel(provider: AiProviderName, apiKey: string, modelId: string) {
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "google":
      return createGoogleGenerativeAI({ apiKey })(modelId);
    case "groq":
      return createGroq({ apiKey })(modelId);
    case "mistral":
      return createMistral({ apiKey })(modelId);
    case "cohere":
      return createCohere({ apiKey })(modelId);
    case "deepseek":
      // DeepSeek is OpenAI-compatible
      return createOpenAI({ apiKey, baseURL: "https://api.deepseek.com/v1" })(modelId);
    case "together":
      // Together AI is OpenAI-compatible
      return createOpenAI({ apiKey, baseURL: "https://api.together.xyz/v1" })(modelId);
    case "openrouter":
      // OpenRouter is OpenAI-compatible
      return createOpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" })(modelId);
    default:
      throw new Error(`Unknown AI provider '${provider}'`);
  }
}

