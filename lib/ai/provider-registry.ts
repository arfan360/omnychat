import type { ModelMessage } from "ai";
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
  taskComplexity?: TaskComplexity;
  requireVision?: boolean;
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
  failed?: boolean;
  errorMessage?: string;
}

export interface ProviderInfo {
  id: AiProviderName;
  name: string;
  logo: string;
  color: string;
  defaultModel: string;
  models: string[];
  keyPrefixes: string[];
  keyPlaceholder: string;
  docsUrl: string;
}

export interface WorkspaceKeyRecord {
  id: string;
  provider: AiProviderName;
  apiKey: string;
  model?: string;
}

export const PROVIDER_REGISTRY: ProviderInfo[] = [
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    logo: "🟠",
    color: "text-orange-600",
    defaultModel: "claude-sonnet-4-6",
    models: ["claude-opus-4-5", "claude-sonnet-4-6", "claude-haiku-4-5", "claude-3-7-sonnet-20250219", "claude-3-5-haiku-20241022"],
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
    models: ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-flash-latest"],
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
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768", "gemma2-9b-it", "llama-3.1-70b-versatile"],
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
    models: ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "open-mistral-7b", "open-mixtral-8x7b"],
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
    models: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "meta-llama/Llama-3.1-8B-Instruct-Turbo", "mistralai/Mixtral-8x7B-Instruct-v0.1", "Qwen/Qwen2.5-72B-Instruct-Turbo"],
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
    models: ["anthropic/claude-sonnet-4-6", "openai/gpt-4o", "google/gemini-2.0-flash", "meta-llama/llama-3.3-70b-instruct", "deepseek/deepseek-chat"],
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

export function detectProviderFromKey(apiKey: string): ProviderInfo | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("sk-ant-")) return PROVIDER_REGISTRY.find((p) => p.id === "anthropic")!;
  if (trimmed.startsWith("sk-or-")) return PROVIDER_REGISTRY.find((p) => p.id === "openrouter")!;
  if (trimmed.startsWith("sk-proj-") || trimmed.startsWith("sk-svcacct-")) return PROVIDER_REGISTRY.find((p) => p.id === "openai")!;
  if (trimmed.startsWith("AIza") || trimmed.startsWith("AQ.")) return PROVIDER_REGISTRY.find((p) => p.id === "google")!;
  if (trimmed.startsWith("gsk_")) return PROVIDER_REGISTRY.find((p) => p.id === "groq")!;
  if (trimmed.startsWith("co_") || (trimmed.length === 40 && /^[A-Za-z0-9]+$/.test(trimmed))) {
    return PROVIDER_REGISTRY.find((p) => p.id === "cohere") ?? null;
  }
  if (trimmed.startsWith("sk-")) {
    return trimmed.length < 50
      ? PROVIDER_REGISTRY.find((p) => p.id === "deepseek")!
      : PROVIDER_REGISTRY.find((p) => p.id === "openai")!;
  }
  if (/^[a-f0-9]{32}$/i.test(trimmed)) return PROVIDER_REGISTRY.find((p) => p.id === "mistral")!;
  return null;
}

export const VISION_PROVIDERS = new Set<AiProviderName>(["google", "openai", "anthropic", "openrouter"]);

const PROVIDER_POWER_RANK: Record<AiProviderName, number> = {
  anthropic: 95, openai: 90, openrouter: 85, google: 80, mistral: 70, deepseek: 68, together: 60, groq: 55, cohere: 50,
};

const PROVIDER_COST_RANK: Record<AiProviderName, number> = {
  groq: 95, google: 90, deepseek: 85, together: 78, cohere: 70, mistral: 65, openrouter: 60, openai: 45, anthropic: 30,
};

export const PROVIDER_TIER_MODELS: Partial<Record<AiProviderName, Record<TaskComplexity, string[]>>> = {
  google: {
    fast: ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
    balanced: ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3-flash-preview"],
    power: ["gemini-flash-lite-latest", "gemini-3-flash-preview", "gemini-3.5-flash-lite"],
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
