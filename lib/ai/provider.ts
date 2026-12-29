import { generateText, tool as aiTool, type ModelMessage } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createCohere } from "@ai-sdk/cohere";
import { db } from "@/db";
import { notifications } from "@/db/schema.v4";
import { consumeAdminApiQuotaAtomic } from "@/lib/ai/admin-api-access";
import {
  PROVIDER_REGISTRY,
  PROVIDER_TIER_MODELS,
  rankWorkspaceKeysForTask,
  type AiProviderName,
  type CompletionRequest,
  type CompletionResult,
  type TaskComplexity,
  type WorkspaceKeyRecord,
} from "./provider-registry";
import { getWorkspaceProviderKeys, sanitizeHistoryForProvider } from "./provider-keys";

export * from "./provider-registry";
export {
  clearWorkspaceKeyCache,
  describeWorkspaceRouting,
  getWorkspaceProviderKey,
  getWorkspaceProviderKeys,
} from "./provider-keys";

function isModelCoolingDown(provider: string, model: string): boolean {
  const cache = (globalThis as unknown as { _failedModelCache?: Map<string, number> })._failedModelCache;
  const until = cache?.get(`${provider}:${model}`);
  return until ? Date.now() < until : false;
}

function markModelFailed(provider: string, model: string, cooldownMs = 60_000) {
  const g = globalThis as unknown as { _failedModelCache?: Map<string, number> };
  if (!g._failedModelCache) g._failedModelCache = new Map<string, number>();
  g._failedModelCache.set(`${provider}:${model}`, Date.now() + cooldownMs);
}

function notifyKeyQuotaExhausted(wsId: string, providerName: AiProviderName) {
  const g = globalThis as unknown as { _quotaAlertCache?: Map<string, number> };
  if (!g._quotaAlertCache) g._quotaAlertCache = new Map<string, number>();
  const key = `${wsId}:${providerName}`;
  if (Date.now() < (g._quotaAlertCache.get(key) ?? 0)) return;
  g._quotaAlertCache.set(key, Date.now() + 30 * 60_000);
  const label = PROVIDER_REGISTRY.find((p) => p.id === providerName)?.name || providerName;
  void db
    .insert(notifications)
    .values({
      workspaceId: wsId,
      type: "api_key_quota",
      title: `⚠️ আপনার ${label} API Key-এর কোটা শেষ!`,
      body: `আপনার যুক্ত করা ${label} API Key-এর দৈনিক লিমিট/কোটা শেষ হয়ে গেছে। Settings → AI Provider পাতায় নতুন বা ব্যাকআপ কী যোগ করুন।`,
      linkUrl: "/settings",
    })
    .catch(() => {});
}

function resolveModel(provider: AiProviderName, apiKey: string, modelId: string) {
  switch (provider) {
    case "anthropic": return createAnthropic({ apiKey })(modelId);
    case "openai": return createOpenAI({ apiKey })(modelId);
    case "google": return createGoogleGenerativeAI({ apiKey })(modelId);
    case "groq": return createGroq({ apiKey })(modelId);
    case "mistral": return createMistral({ apiKey })(modelId);
    case "cohere": return createCohere({ apiKey })(modelId);
    case "deepseek": return createOpenAI({ apiKey, baseURL: "https://api.deepseek.com/v1" })(modelId);
    case "together": return createOpenAI({ apiKey, baseURL: "https://api.together.xyz/v1" })(modelId);
    case "openrouter": return createOpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" })(modelId);
    default: throw new Error(`Unknown AI provider '${provider}'`);
  }
}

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
    const quota = await consumeAdminApiQuotaAtomic(workspaceId);
    if (!quota.allowed) {
      if (quota.reason === "ADMIN_API_DISABLED") {
        throw new Error(`ADMIN_API_DISABLED: No personal AI API key configured for workspace ${workspaceId} and allowAdminApi is OFF.`);
      }
      if (quota.reason === "DAILY_QUOTA_EXCEEDED") {
        throw new Error(`DAILY_QUOTA_EXCEEDED: Admin API daily quota reached (${quota.usedToday}/${quota.dailyQuota}).`);
      }
      throw new Error(`Workspace ${workspaceId} has no active AI provider key configured.`);
    }
    const envKeys: WorkspaceKeyRecord[] = [];
    if (process.env.ANTHROPIC_API_KEY) envKeys.push({ id: "env-anthropic", provider: "anthropic", apiKey: process.env.ANTHROPIC_API_KEY });
    const sysGem = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (sysGem) envKeys.push({ id: "env-google", provider: "google", apiKey: sysGem });
    if (process.env.OPENAI_API_KEY) envKeys.push({ id: "env-openai", provider: "openai", apiKey: process.env.OPENAI_API_KEY });
    if (process.env.GROQ_API_KEY) envKeys.push({ id: "env-groq", provider: "groq", apiKey: process.env.GROQ_API_KEY });
    if (envKeys.length === 0) throw new Error(`Workspace ${workspaceId} has no active AI provider key configured.`);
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
    ? Object.fromEntries(req.tools.map((t) => [t.name, aiTool({ description: t.description, inputSchema: t.parameters })]))
    : undefined;

  const modelsToTry: string[] = [];
  const preferredPool = effectiveTier === "balanced" && keyRecord.model ? [keyRecord.model, ...(tierModels ?? [])] : tierModels?.length ? tierModels : [modelId];
  for (const m of preferredPool) {
    if (m && !modelsToTry.includes(m) && !isModelCoolingDown(keyRecord.provider, m)) modelsToTry.push(m);
  }
  if (keyRecord.model && !modelsToTry.includes(keyRecord.model) && !isModelCoolingDown(keyRecord.provider, keyRecord.model)) modelsToTry.push(keyRecord.model);
  if (modelsToTry.length === 0) modelsToTry.push(modelId);

  const sanitizedMessages = sanitizeHistoryForProvider(req.history || [], keyRecord.provider);
  const deadlineAt = req.timeoutMs ? Date.now() + req.timeoutMs : null;
  const deadlineSignal = (): AbortSignal | undefined => {
    if (!deadlineAt) return undefined;
    const left = deadlineAt - Date.now();
    return left > 0 ? AbortSignal.timeout(left) : undefined;
  };

  let lastError: unknown;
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
      if (!replyText && result.toolCalls?.length) {
        try {
          const followUp = await generateText({
            model,
            system: req.systemPrompt,
            messages: [...(sanitizedMessages as ModelMessage[]), { role: "user", content: "অনুগ্রহ করে কাস্টমারের প্রশ্নের একটি পূর্ণাঙ্গ ও সহায়ক উত্তর দিন।" }],
            maxOutputTokens: 1000,
            abortSignal: deadlineSignal(),
          });
          replyText = followUp.text.trim();
        } catch {
          replyText = "";
        }
      }
      return {
        text: replyText,
        toolCalls: (result.toolCalls ?? []).map((c) => ({ name: c.toolName, arguments: (c as { input?: Record<string, unknown> }).input ?? {} })),
        routingMeta: { provider: keyRecord.provider, model: currentModelId, tier: effectiveTier },
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const rec = err && typeof err === "object" ? (err as Record<string, unknown>) : null;
      const errStr = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const statusCode = (rec?.statusCode || rec?.status || ((rec?.data as Record<string, unknown> | undefined)?.error as Record<string, unknown> | undefined)?.code || (rec?.cause as Record<string, unknown> | undefined)?.status) as number | undefined;
      const isQuotaOr404 = statusCode === 429 || statusCode === 404 || /429|quota|404|not_found|resource_exhausted|no longer available|rate limit|insufficient_quota/.test(errStr);
      if (isQuotaOr404) {
        markModelFailed(keyRecord.provider, currentModelId, 60_000);
        if (currentModelId !== modelsToTry[modelsToTry.length - 1]) continue;
        if (!keyRecord.id.startsWith("env-") && /429|quota|resource_exhausted|rate limit/.test(errStr)) {
          notifyKeyQuotaExhausted(workspaceId, keyRecord.provider);
        }
      }
      if (rec?.name === "AbortError" || rec?.name === "TimeoutError" || /abort|timed out/.test(errStr) || (deadlineAt && Date.now() >= deadlineAt)) break;
    }
  }

  for (const altKey of rankedKeys.slice(1)) {
    if (deadlineAt && Date.now() >= deadlineAt) break;
    const altModel = (effectiveTier === "balanced" && altKey.model) || PROVIDER_TIER_MODELS[altKey.provider]?.[effectiveTier]?.[0] || altKey.model || PROVIDER_REGISTRY.find((p) => p.id === altKey.provider)?.defaultModel || "gpt-4o-mini";
    try {
      const result = await generateText({
        model: resolveModel(altKey.provider, altKey.apiKey, altModel),
        system: req.systemPrompt,
        messages: sanitizeHistoryForProvider(req.history || [], altKey.provider) as ModelMessage[],
        tools,
        maxOutputTokens: req.maxTokens ?? 1500,
        maxRetries: 0,
        abortSignal: deadlineSignal(),
      });
      return {
        text: result.text.trim(),
        toolCalls: (result.toolCalls ?? []).map((c) => ({ name: c.toolName, arguments: (c as { input?: Record<string, unknown> }).input ?? {} })),
        routingMeta: { provider: altKey.provider, model: altModel, tier: effectiveTier },
      };
    } catch (altErr) {
      console.warn(`[AI Provider] Backup key ${altKey.provider}:${altModel} failed:`, altErr);
    }
  }

  const sysGem = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const sysSignal = deadlineAt && Date.now() < deadlineAt ? deadlineSignal() : undefined;
  if (!keyRecord.id.startsWith("env-") && (sysGem || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY) && (!deadlineAt || sysSignal)) {
    const quota = await consumeAdminApiQuotaAtomic(workspaceId).catch(() => ({ allowed: false as const }));
    if (quota.allowed) {
      try {
        const fbProvider: AiProviderName = sysGem ? "google" : process.env.OPENAI_API_KEY ? "openai" : "groq";
        const fbKey = sysGem || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY || "";
        const fbModel = sysGem ? "gemini-flash-lite-latest" : process.env.OPENAI_API_KEY ? "gpt-4o-mini" : "llama-3.3-70b-versatile";
        const result = await generateText({
          model: resolveModel(fbProvider, fbKey, fbModel),
          system: req.systemPrompt,
          messages: sanitizeHistoryForProvider(req.history || [], fbProvider) as ModelMessage[],
          tools,
          maxOutputTokens: req.maxTokens ?? 1500,
          maxRetries: 0,
          abortSignal: sysSignal,
        });
        return {
          text: result.text.trim(),
          toolCalls: (result.toolCalls ?? []).map((c) => ({ name: c.toolName, arguments: (c as { input?: Record<string, unknown> }).input ?? {} })),
          routingMeta: { provider: fbProvider, model: fbModel, tier: effectiveTier },
        };
      } catch (sysErr) {
        console.warn("[AI Provider] System fallback failed:", sysErr);
      }
    }
  }

  return {
    text: req.timeoutMs
      ? "জি ভাইয়া, কথাটি পরিষ্কার শুনতে পাইনি। দয়া করে আর একবার বলবেন কি?"
      : "জি ভাইয়া, আপনার মেসেজটি পেয়েছি। এই মুহূর্তে আমাদের সিস্টেমে সামান্য কাজ চলছে। একটু পর আবার চেষ্টা করুন। ধন্যবাদ!",
    toolCalls: [],
    failed: true,
    errorMessage: lastError instanceof Error ? lastError.message : String(lastError ?? "ALL_MODELS_FAILED"),
  };
}
