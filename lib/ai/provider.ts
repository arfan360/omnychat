import { generateText, tool as aiTool, type ModelMessage } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createCohere } from "@ai-sdk/cohere";
import { db } from "@/db";
import { aiProviderKeys } from "@/db/schema.ai";
import { notifications } from "@/db/schema.v4";
import { and, eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { consumeAdminApiQuotaAtomic } from "@/lib/ai/admin-api-access";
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

export type TaskComplexity = "fast" | "balanced" | "power";

export interface CompletionRequest {
  systemPrompt: string;
  history: ModelMessage[];
  tools?: AiToolSpec[];
  maxTokens?: number;
  /**
   * Optional auto-routing hint:
   *  - "fast": lightweight, cheapest model tier (simple text Q&A / quick follow-ups)
   *  - "balanced": mid-tier reliable model (default for normal business chat)
   *  - "power": strongest capable model (multi-image vision, order closing, software coding)
   */
  taskComplexity?: TaskComplexity;
  /** When true, prefers providers that support native image vision. */
  requireVision?: boolean;
  /**
   * Hard wall-clock budget for the WHOLE completion (primary model + every
   * fallback attempt). Live voice turns must never hang for minutes, so they
   * pass a small budget here. Omit for non-interactive jobs.
   */
  timeoutMs?: number;
}

export interface CompletionResult {
  text: string;
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>;
  routingMeta?: {
    provider: AiProviderName;
    model: string;
    tier: TaskComplexity;
  };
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
      "gemini-flash-latest",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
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
  {
    id: "cohere",
    name: "Cohere",
    logo: "🧩",
    color: "text-rose-600",
    defaultModel: "command-r-plus",
    models: ["command-r-plus", "command-r"],
    keyPrefixes: ["co_"],
    keyPlaceholder: "co_… (Cohere)",
    docsUrl: "https://dashboard.cohere.com/api-keys",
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
  if (trimmed.startsWith("co_") || (trimmed.length === 40 && /^[A-Za-z0-9]+$/.test(trimmed))) {
    return PROVIDER_REGISTRY.find((p) => p.id === "cohere") ?? null;
  }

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

// ─── Runtime key loading & caching (Multi-Key Failover Support) ───────────────

export interface WorkspaceKeyRecord {
  id: string;
  provider: AiProviderName;
  apiKey: string;
  model?: string;
}

interface CachedKeyList {
  records: WorkspaceKeyRecord[];
  expiresAt: number;
}
const workspaceKeyCache = new Map<string, CachedKeyList>();

export function clearWorkspaceKeyCache(workspaceId?: string) {
  if (workspaceId) workspaceKeyCache.delete(workspaceId);
  else workspaceKeyCache.clear();
}

export async function getWorkspaceProviderKeys(
  workspaceId: string
): Promise<WorkspaceKeyRecord[]> {
  const cached = workspaceKeyCache.get(workspaceId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.records;
  }

  try {
    const rows = await db
      .select({
        id: aiProviderKeys.id,
        provider: aiProviderKeys.provider,
        encryptedKey: aiProviderKeys.encryptedKey,
        keyIv: aiProviderKeys.keyIv,
        keyTag: aiProviderKeys.keyTag,
        label: aiProviderKeys.label,
      })
      .from(aiProviderKeys)
      .where(and(eq(aiProviderKeys.workspaceId, workspaceId), eq(aiProviderKeys.isActive, true)));

    const records: WorkspaceKeyRecord[] = [];
    for (const row of rows) {
      try {
        const apiKey = decryptSecret({ ciphertext: row.encryptedKey, iv: row.keyIv, tag: row.keyTag });
        const colonIdx = row.label.indexOf(":");
        const model = colonIdx >= 0 ? row.label.slice(colonIdx + 1).trim() || undefined : undefined;
        records.push({ id: row.id, provider: row.provider as AiProviderName, apiKey, model });
      } catch (decErr) {
        console.warn(`[AI Provider] Skipping undecryptable key ${row.id}:`, decErr);
      }
    }

    workspaceKeyCache.set(workspaceId, { records, expiresAt: Date.now() + 60_000 });
    return records;
  } catch (err) {
    if (cached) return cached.records;
    console.error(`[AI Provider] Key load failed for workspace ${workspaceId}:`, err);
    return [];
  }
}

export async function getWorkspaceProviderKey(
  workspaceId: string
): Promise<{ provider: AiProviderName; apiKey: string; model?: string } | null> {
  const all = await getWorkspaceProviderKeys(workspaceId);
  return all[0] ?? null;
}

// ─── Auto Tiered Dynamic Model Routing ───────────────────────────────────────

export const VISION_PROVIDERS = new Set<AiProviderName>(["google", "openai", "anthropic", "openrouter"]);

const PROVIDER_POWER_RANK: Record<AiProviderName, number> = {
  anthropic: 95, // Claude — strongest reasoning & coding
  openai: 90,    // GPT-4o — top multimodal & tool calling
  openrouter: 85,
  google: 80,    // Gemini — top vision + huge speed/value
  mistral: 70,
  deepseek: 68,
  together: 60,
  groq: 55,      // Ultra-fast & very cheap
  cohere: 50,
};

const PROVIDER_COST_RANK: Record<AiProviderName, number> = {
  groq: 95,      // Cheapest / ultra-fast
  google: 90,    // Gemini Flash-Lite very cheap
  deepseek: 85,
  together: 78,
  cohere: 70,
  mistral: 65,
  openrouter: 60,
  openai: 45,
  anthropic: 30, // Most expensive — reserve for power tasks when cheaper keys exist
};

export const PROVIDER_TIER_MODELS: Partial<Record<AiProviderName, Record<TaskComplexity, string[]>>> = {
  google: {
    fast: ["gemini-flash-lite-latest", "gemini-2.5-flash-lite", "gemini-2.5-flash"],
    balanced: ["gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-flash-latest"],
    power: ["gemini-2.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest"],
  },
  openai: {
    fast: ["gpt-4o-mini", "gpt-3.5-turbo", "gpt-4o"],
    balanced: ["gpt-4o-mini", "gpt-4o"],
    power: ["gpt-4o", "gpt-4o-mini"],
  },
  anthropic: {
    fast: ["claude-3-5-haiku-20241022", "claude-haiku-4-5", "claude-sonnet-4-6"],
    balanced: ["claude-haiku-4-5", "claude-sonnet-4-6", "claude-3-5-haiku-20241022"],
    power: ["claude-sonnet-4-6", "claude-3-7-sonnet-20250219", "claude-opus-4-5"],
  },
  groq: {
    fast: ["llama-3.1-8b-instant", "gemma2-9b-it", "llama-3.3-70b-versatile"],
    balanced: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
    power: ["llama-3.3-70b-versatile", "mixtral-8x7b-32768"],
  },
  mistral: {
    fast: ["mistral-small-latest", "open-mistral-7b", "mistral-large-latest"],
    balanced: ["mistral-medium-latest", "mistral-small-latest", "mistral-large-latest"],
    power: ["mistral-large-latest", "mistral-medium-latest"],
  },
  deepseek: {
    fast: ["deepseek-chat"],
    balanced: ["deepseek-chat"],
    power: ["deepseek-reasoner", "deepseek-chat"],
  },
};

export function rankWorkspaceKeysForTask(
  keys: WorkspaceKeyRecord[],
  tier: TaskComplexity,
  requireVision: boolean
): WorkspaceKeyRecord[] {
  if (keys.length <= 1) return keys;
  const copy = [...keys];
  copy.sort((a, b) => {
    // Vision tasks always put vision-capable providers ahead of text-only ones
    if (requireVision) {
      const av = VISION_PROVIDERS.has(a.provider) ? 1 : 0;
      const bv = VISION_PROVIDERS.has(b.provider) ? 1 : 0;
      if (av !== bv) return bv - av;
    }
    const score = (rec: WorkspaceKeyRecord) =>
      tier === "power"
        ? PROVIDER_POWER_RANK[rec.provider] ?? 50
        : tier === "fast"
        ? PROVIDER_COST_RANK[rec.provider] ?? 50
        : Math.round(((PROVIDER_POWER_RANK[rec.provider] ?? 50) + (PROVIDER_COST_RANK[rec.provider] ?? 50)) / 2);
    return score(b) - score(a);
  });
  return copy;
}

/** Describes how the workspace's added API keys are automatically ranked by tier. */
export async function describeWorkspaceRouting(workspaceId: string) {
  const keys = await getWorkspaceProviderKeys(workspaceId);
  const pickLabel = (tier: TaskComplexity, vision = false) => {
    const ranked = rankWorkspaceKeysForTask(keys, tier, vision);
    const chosen = ranked[0];
    if (!chosen) return null;
    const tierList = PROVIDER_TIER_MODELS[chosen.provider]?.[tier];
    const model =
      tier === "balanced" && chosen.model
        ? chosen.model
        : tierList?.[0] ?? chosen.model ?? PROVIDER_REGISTRY.find((p) => p.id === chosen.provider)?.defaultModel ?? "auto";
    return { provider: chosen.provider, model };
  };
  return {
    keyCount: keys.length,
    mode: keys.length === 0 ? "none" : keys.length === 1 ? "single_key_smart_tier" : "multi_key_auto_ranked",
    tiers: {
      fast: pickLabel("fast"),
      balanced: pickLabel("balanced"),
      power: pickLabel("power", true),
    },
  };
}

// ─── Model resolution ─────────────────────────────────────────────────────────

export async function completeForWorkspace(
  workspaceId: string,
  req: CompletionRequest
): Promise<CompletionResult> {
  const isVoiceTurn = typeof req.timeoutMs === "number" && req.timeoutMs > 0;
  const effectiveTier: TaskComplexity =
    req.taskComplexity ?? (isVoiceTurn ? "fast" : req.requireVision ? "power" : "balanced");
  const requireVision = Boolean(req.requireVision);

  let allKeys = await getWorkspaceProviderKeys(workspaceId);
  if (allKeys.length === 0) {
    // Immediate-effect DB check (ZERO cache): never silently spend the Admin's system key
    // unless `workspaces.allow_admin_api = true` AND daily quota allows it.
    const quota = await consumeAdminApiQuotaAtomic(workspaceId);
    if (!quota.allowed) {
      if (quota.reason === "ADMIN_API_DISABLED") {
        throw new Error(
          `ADMIN_API_DISABLED: No personal AI API key configured for workspace ${workspaceId} and allowAdminApi is OFF.`
        );
      }
      if (quota.reason === "DAILY_QUOTA_EXCEEDED") {
        throw new Error(
          `DAILY_QUOTA_EXCEEDED: Admin API daily quota reached (${quota.usedToday}/${quota.dailyQuota}). Add your own API key under Settings → AI Provider.`
        );
      }
      throw new Error(
        `Workspace ${workspaceId} has no active AI provider key configured. ` +
          `Add one under Settings → AI Provider before enabling AI replies.`
      );
    }

    const envKeys: WorkspaceKeyRecord[] = [];
    const systemGeminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const systemOpenAiKey = process.env.OPENAI_API_KEY;
    const systemGroqKey = process.env.GROQ_API_KEY;
    const systemAnthropicKey = process.env.ANTHROPIC_API_KEY;

    if (systemAnthropicKey) envKeys.push({ id: "env-anthropic", provider: "anthropic", apiKey: systemAnthropicKey });
    if (systemGeminiKey) envKeys.push({ id: "env-google", provider: "google", apiKey: systemGeminiKey });
    if (systemOpenAiKey) envKeys.push({ id: "env-openai", provider: "openai", apiKey: systemOpenAiKey });
    if (systemGroqKey) envKeys.push({ id: "env-groq", provider: "groq", apiKey: systemGroqKey });

    if (envKeys.length === 0) {
      throw new Error(
        `Workspace ${workspaceId} has no active AI provider key configured. ` +
          `Add one under Settings → AI Provider before enabling AI replies.`
      );
    }
    allKeys = envKeys;
  }

  const rankedKeys = rankWorkspaceKeysForTask(allKeys, effectiveTier, requireVision);
  const keyRecord = rankedKeys[0];

  const providerInfo = PROVIDER_REGISTRY.find((p) => p.id === keyRecord.provider);
  const tierModels = PROVIDER_TIER_MODELS[keyRecord.provider]?.[effectiveTier];
  const modelId =
    effectiveTier === "balanced" && keyRecord.model
      ? keyRecord.model
      : tierModels?.[0] ?? keyRecord.model ?? providerInfo?.defaultModel ?? "gpt-4o";

  const tools = req.tools
    ? Object.fromEntries(
        req.tools.map((t) => [
          t.name,
          aiTool({ description: t.description, inputSchema: t.parameters }),
        ])
      )
    : undefined;

  // In-memory circuit breaker for failing/quota-exhausted models (keyed by provider:model)
  const failedModelCache = (globalThis as unknown as { _failedModelCache?: Map<string, number> })._failedModelCache || new Map<string, number>();
  (globalThis as unknown as { _failedModelCache?: Map<string, number> })._failedModelCache = failedModelCache;
  const isModelCoolingDown = (p: string, m: string) => {
    const until = failedModelCache.get(`${p}:${m}`);
    return until ? Date.now() < until : false;
  };
  const markModelFailed = (p: string, m: string, cooldownMs = 60_000) => {
    failedModelCache.set(`${p}:${m}`, Date.now() + cooldownMs);
  };

  // Notify merchant at most once per 30 minutes when their own API key hits quota/429
  const notifyKeyQuotaExhausted = (wsId: string, providerName: AiProviderName) => {
    const alertCache =
      (globalThis as unknown as { _quotaAlertCache?: Map<string, number> })._quotaAlertCache ||
      new Map<string, number>();
    (globalThis as unknown as { _quotaAlertCache?: Map<string, number> })._quotaAlertCache = alertCache;
    const key = `${wsId}:${providerName}`;
    const nextAllowed = alertCache.get(key) ?? 0;
    if (Date.now() < nextAllowed) return;
    alertCache.set(key, Date.now() + 30 * 60_000);
    const label = PROVIDER_REGISTRY.find((p) => p.id === providerName)?.name || providerName;
    void db
      .insert(notifications)
      .values({
        workspaceId: wsId,
        type: "api_key_quota",
        title: `⚠️ আপনার ${label} API Key-এর কোটা শেষ!`,
        body: `আপনার যুক্ত করা ${label} API Key-এর দৈনিক লিমিট/কোটা শেষ হয়ে গেছে। AI নিরবচ্ছিন্ন রাখতে Settings → AI Provider পাতায় গিয়ে নতুন কী অথবা একটি ব্যাকআপ কী (যেমন Groq/OpenRouter) যোগ করুন।`,
        linkUrl: "/settings",
      })
      .catch(() => {});
  };

  const modelsToTry: string[] = [];
  const preferredPool =
    effectiveTier === "balanced" && keyRecord.model
      ? [keyRecord.model, ...(tierModels ?? [])]
      : tierModels && tierModels.length > 0
      ? tierModels
      : [modelId];
  for (const m of preferredPool) {
    if (m && !modelsToTry.includes(m) && !isModelCoolingDown(keyRecord.provider, m)) {
      modelsToTry.push(m);
    }
  }
  if (keyRecord.model && !modelsToTry.includes(keyRecord.model) && !isModelCoolingDown(keyRecord.provider, keyRecord.model)) {
    modelsToTry.push(keyRecord.model);
  }
  if (modelsToTry.length === 0) {
    modelsToTry.push(modelId);
  }

  // Sanitize history messages for AI provider compliance (especially Google Gemini):
  // 1. Must alternate user <-> assistant
  // 2. Must start with a user message
  // 3. Must end with a user message (if history is empty or ends on assistant, append invite)
  // 4. Preserve REAL multimodal image parts on user messages for vision-capable providers!
  const rawHistory = req.history || [];
  const canSeeImages = ["google", "openai", "anthropic", "openrouter"].includes(keyRecord.provider);
  const sanitizedMessages: Array<
    | { role: "assistant"; content: string }
    | {
        role: "user";
        content:
          | string
          | Array<
              | { type: "text"; text: string }
              | { type: "image"; image: string | URL }
            >;
      }
  > = [];

  for (const msg of rawHistory) {
    const role = msg.role === "assistant" ? "assistant" : "user";
    if (role === "assistant") {
      const text =
        typeof msg.content === "string"
          ? msg.content.trim()
          : Array.isArray(msg.content)
          ? msg.content
              .map((p) => (typeof p === "string" ? p : p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
              .join(" ")
              .trim()
          : "";
      if (!text) continue;
      const last = sanitizedMessages[sanitizedMessages.length - 1];
      if (last && last.role === "assistant") {
        last.content += `\n${text}`;
      } else {
        sanitizedMessages.push({ role: "assistant", content: text });
      }
      continue;
    }

    // User message — keep image parts intact when provider supports vision
    if (Array.isArray(msg.content) && canSeeImages) {
      const parts: Array<{ type: "text"; text: string } | { type: "image"; image: string | URL }> = [];
      for (const p of msg.content) {
        if (p && typeof p === "object") {
          const obj = p as { type?: string; text?: unknown; image?: unknown };
          if (obj.type === "text" && typeof obj.text === "string" && obj.text.trim()) {
            parts.push({ type: "text", text: obj.text.trim() });
          } else if (obj.type === "image" && (typeof obj.image === "string" || obj.image instanceof URL)) {
            parts.push({ type: "image", image: obj.image });
          }
        }
      }
      if (parts.length === 0) continue;
      const last = sanitizedMessages[sanitizedMessages.length - 1];
      if (last && last.role === "user") {
        const prevParts =
          typeof last.content === "string"
            ? [{ type: "text" as const, text: last.content }]
            : [...last.content];
        last.content = [...prevParts, ...parts];
      } else {
        sanitizedMessages.push({ role: "user", content: parts });
      }
      continue;
    }

    let text = "";
    if (typeof msg.content === "string") {
      text = msg.content.trim();
    } else if (Array.isArray(msg.content)) {
      text = msg.content
        .map((p) => (typeof p === "string" ? p : (p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")))
        .join(" ")
        .trim();
    }
    if (!text) continue;
    const last = sanitizedMessages[sanitizedMessages.length - 1];
    if (last && last.role === "user") {
      if (typeof last.content === "string") {
        last.content += `\n${text}`;
      } else {
        last.content.push({ type: "text", text });
      }
    } else {
      sanitizedMessages.push({ role: "user", content: text });
    }
  }

  while (sanitizedMessages.length > 0 && sanitizedMessages[0].role !== "user") {
    sanitizedMessages.shift();
  }

  if (sanitizedMessages.length === 0) {
    sanitizedMessages.push({ role: "user", content: "আসসালামু আলাইকুম" });
  }

  if (sanitizedMessages[sanitizedMessages.length - 1].role !== "user") {
    sanitizedMessages.push({ role: "user", content: "দয়া করে বলুন।" });
  }

  let lastError: unknown;
  // Live callers (voice turns) give us a hard budget. The fallback chain can
  // otherwise burn one round trip per model (quota 429s, 404s, hung sockets)
  // and take 13-38s per turn, which reads to a customer as "AI stopped
  // answering". The deadline spans ALL attempts, not just one of them.
  const deadlineAt = req.timeoutMs ? Date.now() + req.timeoutMs : null;
  const deadlineSignal = (): AbortSignal | undefined => {
    if (!deadlineAt) return undefined;
    const left = deadlineAt - Date.now();
    if (left <= 0) return undefined;
    return AbortSignal.timeout(left);
  };
  for (const currentModelId of modelsToTry) {
    const abortSignal = deadlineSignal();
    if (deadlineAt && !abortSignal) break;
    try {
      const model = resolveModel(keyRecord.provider, keyRecord.apiKey, currentModelId);
      const result = await generateText({
        model,
        system: req.systemPrompt,
        messages: sanitizedMessages as ModelMessage[],
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
        maxRetries: 0,
        abortSignal,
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
              { role: "user", content: "অনুগ্রহ করে কাস্টমারের প্রশ্নের একটি পূর্ণাঙ্গ ও সহায়ক উত্তর দিন।" },
            ],
            maxOutputTokens: 1000,
            abortSignal: deadlineSignal(),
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
        routingMeta: {
          provider: keyRecord.provider,
          model: currentModelId,
          tier: effectiveTier,
        },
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

      if (isQuotaOrNotFound) {
        markModelFailed(keyRecord.provider, currentModelId, 60_000);
        if (currentModelId !== modelsToTry[modelsToTry.length - 1]) {
          console.warn(`[AI Provider] ${currentModelId} failed (${errStr.slice(0, 100)}), auto-falling back to next model...`);
          continue;
        }
        // All models under this merchant's own key exhausted quota/429 -> alert merchant!
        if (!keyRecord.id.startsWith("env-") && (statusCode === 429 || errStr.includes("quota") || errStr.includes("resource_exhausted") || errStr.includes("rate limit"))) {
          notifyKeyQuotaExhausted(workspaceId, keyRecord.provider);
        }
      }

      // Deadline hit (or transport abort): more models would only widen the
      // dead-air window, so stop and fall through to the polite standby reply.
      const isAbort =
        (errRecord?.name as string | undefined) === "AbortError" ||
        (errRecord?.name as string | undefined) === "TimeoutError" ||
        errStr.includes("abort") ||
        errStr.includes("timed out");
      if (isAbort || (deadlineAt && Date.now() >= deadlineAt)) break;
    }
  }

  // Multi-key Workspace Failover: Try remaining ranked workspace keys if primary provider fails
  for (const altKey of rankedKeys.slice(1)) {
    if (deadlineAt && Date.now() >= deadlineAt) break;
    const altInfo = PROVIDER_REGISTRY.find((p) => p.id === altKey.provider);
    const altTierModels = PROVIDER_TIER_MODELS[altKey.provider]?.[effectiveTier];
    const altModel =
      effectiveTier === "balanced" && altKey.model
        ? altKey.model
        : altTierModels?.[0] ?? altKey.model ?? altInfo?.defaultModel ?? "gpt-4o-mini";
    try {
      const model = resolveModel(altKey.provider, altKey.apiKey, altModel);
      const result = await generateText({
        model,
        system: req.systemPrompt,
        messages: sanitizedMessages as ModelMessage[],
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
        maxRetries: 0,
        abortSignal: deadlineSignal(),
      });
      return {
        text: result.text.trim(),
        toolCalls: (result.toolCalls ?? []).map((c) => ({
          name: c.toolName,
          arguments: (c as { input?: Record<string, unknown> }).input ?? {},
        })),
        routingMeta: {
          provider: altKey.provider,
          model: altModel,
          tier: effectiveTier,
        },
      };
    } catch (altErr) {
      console.warn(`[AI Provider] Backup workspace key ${altKey.provider}:${altModel} failed:`, altErr);
    }
  }

  // Multi-tier Fallback: If user's keys exhausted daily limit/quota, try system backup key if present
  const systemGeminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const systemOpenAiKey = process.env.OPENAI_API_KEY;
  const systemGroqKey = process.env.GROQ_API_KEY;

  const systemFallbackSignal = deadlineAt && Date.now() < deadlineAt ? deadlineSignal() : undefined;
  if ((systemGeminiKey || systemOpenAiKey || systemGroqKey) && (!deadlineAt || systemFallbackSignal)) {
    try {
      const fallbackProvider: AiProviderName = systemGeminiKey ? "google" : systemOpenAiKey ? "openai" : "groq";
      const fallbackKey = systemGeminiKey || systemOpenAiKey || systemGroqKey || "";
      const fallbackModel = systemGeminiKey ? "gemini-flash-lite-latest" : systemOpenAiKey ? "gpt-4o-mini" : "llama-3.3-70b-versatile";
      
      const model = resolveModel(fallbackProvider, fallbackKey, fallbackModel);
      const result = await generateText({
        model,
        system: req.systemPrompt,
        messages: sanitizedMessages as ModelMessage[],
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
        maxRetries: 0,
        abortSignal: systemFallbackSignal,
      });

      return {
        text: result.text.trim(),
        toolCalls: (result.toolCalls ?? []).map((c) => ({
          name: c.toolName,
          arguments: (c as { input?: Record<string, unknown> }).input ?? {},
        })),
        routingMeta: {
          provider: fallbackProvider,
          model: fallbackModel,
          tier: effectiveTier,
        },
      };
    } catch (sysErr) {
      console.warn("[AI Provider] System fallback attempt failed:", sysErr);
    }
  }

  // Graceful Anti-Lockout Response: If all keys/quotas are exhausted, never leave the customer stuck
  console.error("[AI Provider] All models and keys failed. Returning polite standby response. Last error:", lastError);
  return {
    text: req.timeoutMs
      ? "জি ভাইয়া, কথাটি পরিষ্কার শুনতে পাইনি। দয়া করে আর একবার বলবেন কি?"
      : "জি ভাইয়া, আপনার মেসেজটি পেয়েছি। এই মুহূর্তে আমাদের সিস্টেমে সামান্য কাজ চলছে। আপনি আপনার প্রশ্ন বা কি পণ্য লাগবে তা লিখে রাখুন, আমাদের টিম খুব দ্রুতই আপনাকে সরাসরি রিপ্লাই দিচ্ছে। অথবা সরাসরি কথা বলতে আমাদের হটলাইন নম্বরে কল করতে পারেন। ধন্যবাদ!",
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

