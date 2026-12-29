import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { decryptSecret } from "@/lib/security/encryption";
import { getWorkspaceProviderKeys, type AiProviderName } from "@/lib/ai/provider";
import { getTelegramCredentials } from "@/lib/telegram/client";

export interface RawAttachment {
  type: "image" | "audio" | "file";
  url: string;
  mimeType?: string;
}

export interface FetchedMedia {
  bytes: Buffer;
  mimeType: string;
  fileName: string;
}

const MAX_MEDIA_BYTES = 18 * 1024 * 1024; // 18MB safety ceiling for voice/image intake

function guessExt(mimeType: string, fallbackType: "image" | "audio"): string {
  const m = mimeType.toLowerCase();
  if (m.includes("ogg") || m.includes("opus")) return ".ogg";
  if (m.includes("webm")) return ".webm";
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return ".m4a";
  if (m.includes("wav")) return ".wav";
  if (m.includes("png")) return ".png";
  if (m.includes("webp")) return ".webp";
  if (m.includes("gif")) return ".gif";
  return fallbackType === "audio" ? ".ogg" : ".jpg";
}

function getAllCandidateKeys(
  workspaceKeys: Array<{ provider: AiProviderName; apiKey: string }>
): Array<{ provider: AiProviderName; apiKey: string }> {
  const out = [...workspaceKeys];
  const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const oKey = process.env.OPENAI_API_KEY;
  const grKey = process.env.GROQ_API_KEY;
  if (gKey && !out.some((k) => k.provider === "google" && k.apiKey === gKey)) {
    out.push({ provider: "google", apiKey: gKey });
  }
  if (grKey && !out.some((k) => k.provider === "groq" && k.apiKey === grKey)) {
    out.push({ provider: "groq", apiKey: grKey });
  }
  if (oKey && !out.some((k) => k.provider === "openai" && k.apiKey === oKey)) {
    out.push({ provider: "openai", apiKey: oKey });
  }
  return out;
}

/**
 * Fetches actual image/audio bytes from:
 *  - Inline data URLs (`data:image/...;base64,...` or `data:audio/...;base64,...`)
 *  - WhatsApp Cloud API media references (`whatsapp:media:<mediaId>`)
 *  - Public HTTPS URLs (Facebook Messenger, Instagram, Telegram)
 */
export async function fetchMediaBytes(
  workspaceId: string,
  channelId: string | undefined,
  att: RawAttachment
): Promise<FetchedMedia | null> {
  if (!att.url) return null;

  // 1. Inline base64 data URL (e.g. from /automatic practice simulator)
  if (att.url.startsWith("data:")) {
    const match = att.url.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/i);
    if (!match) return null;
    const mimeType = match[1].toLowerCase();
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) return null;
    return {
      bytes,
      mimeType,
      fileName: `media${guessExt(mimeType, att.type === "audio" ? "audio" : "image")}`,
    };
  }

  // 2. WhatsApp Cloud API media ID (`whatsapp:media:<id>`)
  if (att.url.startsWith("whatsapp:media:")) {
    const mediaId = att.url.replace("whatsapp:media:", "").trim();
    if (!mediaId) return null;

    const [waChannel] = await db
      .select({
        encryptedCredentials: channels.encryptedCredentials,
        credentialsIv: channels.credentialsIv,
        credentialsTag: channels.credentialsTag,
      })
      .from(channels)
      .where(
        channelId
          ? and(eq(channels.id, channelId), eq(channels.workspaceId, workspaceId))
          : and(eq(channels.workspaceId, workspaceId), eq(channels.channelType, "whatsapp"))
      )
      .limit(1);

    if (
      !waChannel?.encryptedCredentials ||
      !waChannel.credentialsIv ||
      !waChannel.credentialsTag
    ) {
      return null;
    }

    let accessToken = decryptSecret({
      ciphertext: waChannel.encryptedCredentials,
      iv: waChannel.credentialsIv,
      tag: waChannel.credentialsTag,
    }).trim();
    if (accessToken.startsWith("{")) {
      try {
        const obj = JSON.parse(accessToken) as { accessToken?: string };
        if (obj.accessToken) accessToken = obj.accessToken;
      } catch {
        // Keep raw
      }
    }

    try {
      const metaRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!metaRes.ok) return null;
      const metaJson = (await metaRes.json()) as { url?: string; mime_type?: string };
      if (!metaJson.url) return null;

      const binRes = await fetch(metaJson.url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(25_000),
      });
      if (!binRes.ok) return null;
      const bytes = Buffer.from(await binRes.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) return null;
      const mimeType = (metaJson.mime_type || att.mimeType || binRes.headers.get("content-type") || "application/octet-stream").split(";")[0].trim();
      return {
        bytes,
        mimeType,
        fileName: `wa_${mediaId}${guessExt(mimeType, att.type === "audio" ? "audio" : "image")}`,
      };
    } catch {
      return null;
    }
  }

  // 2b. Telegram Bot API file reference (`telegram:file:<file_id>`)
  if (att.url.startsWith("telegram:file:")) {
    const fileId = att.url.replace("telegram:file:", "").trim();
    if (!fileId || !channelId) return null;
    try {
      const { botToken } = await getTelegramCredentials(channelId);
      const metaRes = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
        { signal: AbortSignal.timeout(15_000) }
      );
      if (!metaRes.ok) return null;
      const metaJson = (await metaRes.json()) as { ok?: boolean; result?: { file_path?: string } };
      const filePath = metaJson.result?.file_path;
      if (!metaJson.ok || !filePath) return null;

      const binRes = await fetch(
        `https://api.telegram.org/file/bot${botToken}/${filePath}`,
        { signal: AbortSignal.timeout(25_000) }
      );
      if (!binRes.ok) return null;
      const bytes = Buffer.from(await binRes.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) return null;
      const rawMime = att.mimeType || binRes.headers.get("content-type") || (att.type === "audio" ? "audio/ogg" : "image/jpeg");
      const mimeType = rawMime.split(";")[0].trim().toLowerCase();
      return {
        bytes,
        mimeType,
        fileName: `tg_${fileId.slice(0, 12)}${guessExt(mimeType, att.type === "audio" ? "audio" : "image")}`,
      };
    } catch {
      return null;
    }
  }

  // 3. Direct HTTPS/HTTP URL (Messenger, Instagram, Telegram)
  if (/^https?:\/\//i.test(att.url)) {
    try {
      const res = await fetch(att.url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return null;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) return null;
      const rawMime = att.mimeType || res.headers.get("content-type") || (att.type === "audio" ? "audio/ogg" : "image/jpeg");
      const mimeType = rawMime.split(";")[0].trim().toLowerCase();
      return {
        bytes,
        mimeType,
        fileName: `attachment${guessExt(mimeType, att.type === "audio" ? "audio" : "image")}`,
      };
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Transcribes a customer voice message (Bengali / Banglish / English) using
 * the workspace's single BYO AI API key:
 *   1. Google Gemini inline audio (native Bengali understanding)
 *   2. Groq Whisper (`whisper-large-v3-turbo`)
 *   3. OpenAI Whisper (`whisper-1`)
 */
export async function transcribeCustomerVoice(
  workspaceId: string,
  media: FetchedMedia
): Promise<{ ok: true; transcript: string; providerUsed: string } | { ok: false; error: string }> {
  const keys = getAllCandidateKeys(await getWorkspaceProviderKeys(workspaceId));
  if (keys.length === 0) {
    return { ok: false, error: "ভয়েস বোঝার জন্য Settings-এ Gemini, Groq অথবা OpenAI API Key প্রয়োজন।" };
  }

  // 1. Google Gemini native multimodal audio transcription (best for Bengali/Banglish)
  const googleKey = keys.find((k) => k.provider === "google")?.apiKey;
  if (googleKey) {
    const models = ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.0-flash"];
    const base64Audio = media.bytes.toString("base64");
    const safeMime = media.mimeType.startsWith("audio/") ? media.mimeType : "audio/ogg";

    for (const modelId of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(googleKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: "Transcribe this customer voice message verbatim in the EXACT language spoken (auto-detect ANY language: Bengali, Banglish, English, Hindi, Urdu, Arabic, Spanish, French, Tamil, Chinese, etc.). Return ONLY the spoken words without explanations. If audio is completely silent or unintelligible, return '[UNINTELLIGIBLE]'.",
                    },
                    {
                      inlineData: { mimeType: safeMime, data: base64Audio },
                    },
                  ],
                },
              ],
            }),
            signal: AbortSignal.timeout(30_000),
          }
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
        if (text && !text.includes("[UNINTELLIGIBLE]")) {
          return { ok: true, transcript: text, providerUsed: `google:${modelId}` };
        }
      } catch {
        // Try next model/provider
      }
    }
  }

  // 2. Groq Whisper (`whisper-large-v3-turbo`)
  const groqKey = keys.find((k) => k.provider === "groq")?.apiKey;
  if (groqKey) {
    try {
      const fd = new FormData();
      fd.append("file", new Blob([new Uint8Array(media.bytes)], { type: media.mimeType }), media.fileName);
      fd.append("model", "whisper-large-v3-turbo");
      fd.append("response_format", "json");
      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqKey}` },
        body: fd,
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { text?: string };
        const text = json.text?.trim() || "";
        if (text) return { ok: true, transcript: text, providerUsed: "groq:whisper-large-v3-turbo" };
      }
    } catch {
      // Fallback to OpenAI Whisper
    }
  }

  // 3. OpenAI Whisper (`whisper-1`)
  const openaiKey = keys.find((k) => k.provider === "openai")?.apiKey;
  if (openaiKey) {
    try {
      const fd = new FormData();
      fd.append("file", new Blob([new Uint8Array(media.bytes)], { type: media.mimeType }), media.fileName);
      fd.append("model", "whisper-1");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: fd,
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { text?: string };
        const text = json.text?.trim() || "";
        if (text) return { ok: true, transcript: text, providerUsed: "openai:whisper-1" };
      }
    } catch {
      // Return honest failure below
    }
  }

  return { ok: false, error: "ভয়েস মেসেজটি ট্রান্সক্রাইব করা যায়নি।" };
}

/**
 * Checks whether the workspace currently has keys capable of:
 *   - Image Vision (Gemini / OpenAI / Anthropic / OpenRouter)
 *   - Voice Transcription (Gemini / Groq / OpenAI)
 */
export async function getMediaCapabilities(workspaceId: string): Promise<{
  imageVisionReady: boolean;
  voiceTranscriptionReady: boolean;
  providers: string[];
}> {
  const keys = getAllCandidateKeys(await getWorkspaceProviderKeys(workspaceId));
  const providers = Array.from(new Set(keys.map((k) => k.provider)));
  return {
    imageVisionReady: providers.some((p) =>
      ["google", "openai", "anthropic", "openrouter"].includes(p)
    ),
    voiceTranscriptionReady: providers.some((p) =>
      ["google", "groq", "openai"].includes(p)
    ),
    providers,
  };
}

/**
 * Heuristic check for blatant spam/gibberish or human-escalation triggers
 * (angry customer, refund/return/exchange, legal complaint) matching the video.
 */
export function classifyMessageUrgency(text: string): "normal" | "escalate_human" | "spam" {
  const t = text.trim().toLowerCase();
  if (!t) return "normal";

  // Angry / refund / complaint escalation
  if (/(রিফান্ড|টাকা ফেরত|ক্ষতিপূরণ|প্রতারণা|থানা|মামলা|নষ্ট|ভাঙা|বদলে|exchange|refund|return|damaged|broken|scam|fake|complaint|অভিযোগ|রাগ)/i.test(t)) {
    return "escalate_human";
  }

  // Repeated gibberish/troll messages (e.g. "asdfghjkl", "tumi ki robot", "ekta gaan shuna")
  if (
    /^(asdf|qwer|zxcv|hjkl|ha+h+a+|lol+|test\d*|\?{3,}|!{3,})$/i.test(t) ||
    /(একটা গান শোনাও|ekta gaan|match e ke jitbe|আজকে ম্যাচে কে জিতবে)/i.test(t)
  ) {
    return "spam";
  }

  return "normal";
}
