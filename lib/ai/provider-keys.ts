import type { ModelMessage } from "ai";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { aiProviderKeys } from "@/db/schema.ai";
import { decryptSecret } from "@/lib/security/encryption";
import {
  PROVIDER_REGISTRY,
  PROVIDER_TIER_MODELS,
  VISION_PROVIDERS,
  rankWorkspaceKeysForTask,
  type AiProviderName,
  type TaskComplexity,
  type WorkspaceKeyRecord,
} from "./provider-registry";

interface CachedKeyList {
  records: WorkspaceKeyRecord[];
  expiresAt: number;
}
const workspaceKeyCache = new Map<string, CachedKeyList>();

export function clearWorkspaceKeyCache(workspaceId?: string) {
  if (workspaceId) workspaceKeyCache.delete(workspaceId);
  else workspaceKeyCache.clear();
}

export async function getWorkspaceProviderKeys(workspaceId: string): Promise<WorkspaceKeyRecord[]> {
  const cached = workspaceKeyCache.get(workspaceId);
  if (cached && Date.now() < cached.expiresAt) return cached.records;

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

export async function describeWorkspaceRouting(workspaceId: string) {
  const keys = await getWorkspaceProviderKeys(workspaceId);
  const pickLabel = (tier: TaskComplexity, vision = false) => {
    const chosen = rankWorkspaceKeysForTask(keys, tier, vision)[0];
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
    tiers: { fast: pickLabel("fast"), balanced: pickLabel("balanced"), power: pickLabel("power", true) },
  };
}

export type SanitizedMessage =
  | { role: "assistant"; content: string }
  | { role: "user"; content: string | Array<{ type: "text"; text: string } | { type: "image"; image: string | URL }> };

/**
 * Sanitizes conversation history for strict provider compliance (alternating user/assistant,
 * starts/ends with user, preserves multimodal image parts for vision-capable providers).
 */
export function sanitizeHistoryForProvider(rawHistory: ModelMessage[], provider: AiProviderName): SanitizedMessage[] {
  const canSeeImages = VISION_PROVIDERS.has(provider);
  const sanitizedMessages: SanitizedMessage[] = [];

  for (const msg of rawHistory || []) {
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
      if (last && last.role === "assistant") last.content += `\n${text}`;
      else sanitizedMessages.push({ role: "assistant", content: text });
      continue;
    }

    if (Array.isArray(msg.content) && canSeeImages) {
      const parts: Array<{ type: "text"; text: string } | { type: "image"; image: string | URL }> = [];
      for (const p of msg.content) {
        if (p && typeof p === "object") {
          const obj = p as { type?: string; text?: unknown; image?: unknown };
          if (obj.type === "text" && typeof obj.text === "string" && obj.text.trim()) parts.push({ type: "text", text: obj.text.trim() });
          else if (obj.type === "image" && (typeof obj.image === "string" || obj.image instanceof URL)) parts.push({ type: "image", image: obj.image });
        }
      }
      if (parts.length === 0) continue;
      const last = sanitizedMessages[sanitizedMessages.length - 1];
      if (last && last.role === "user") {
        const prevParts = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : [...last.content];
        last.content = [...prevParts, ...parts];
      } else {
        sanitizedMessages.push({ role: "user", content: parts });
      }
      continue;
    }

    let text = "";
    if (typeof msg.content === "string") text = msg.content.trim();
    else if (Array.isArray(msg.content)) {
      text = msg.content
        .map((p) => (typeof p === "string" ? p : p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
        .join(" ")
        .trim();
    }
    if (!text) continue;
    const last = sanitizedMessages[sanitizedMessages.length - 1];
    if (last && last.role === "user") {
      if (typeof last.content === "string") last.content += `\n${text}`;
      else last.content.push({ type: "text", text });
    } else {
      sanitizedMessages.push({ role: "user", content: text });
    }
  }

  while (sanitizedMessages.length > 0 && sanitizedMessages[0].role !== "user") sanitizedMessages.shift();
  if (sanitizedMessages.length === 0) sanitizedMessages.push({ role: "user", content: "আসসালামু আলাইকুম" });
  if (sanitizedMessages[sanitizedMessages.length - 1].role !== "user") sanitizedMessages.push({ role: "user", content: "দয়া করে বলুন।" });

  return sanitizedMessages;
}
