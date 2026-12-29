import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";

const VoiceTurnSchema = z.object({
  audioBase64: z.string().min(60).max(8_000_000),
  mimeType: z.string().min(5).max(80).default("audio/webm"),
  locale: z.enum(["bn", "en"]).default("bn"),
  voiceReply: z.boolean().default(true),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(2000),
      })
    )
    .max(12)
    .optional(),
});

/**
 * POST /api/assistant/voice-turn
 *
 * Accepts raw recorded audio (MediaRecorder WebM/MP4/OGG/WAV) directly from the
 * browser/webview and sends it to Google Gemini (using the workspace's own BYOK
 * key) so the user can talk directly to the AI in Bengali/English EVEN when
 * Chromium Web Speech API fails with `network` or is unavailable in a webview.
 *
 * Returns `{ ok: true, transcript, reply }` in a single fast round-trip.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });
  }

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = VoiceTurnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_AUDIO", message: "অডিও ডেটা সঠিক নয়।" },
      { status: 400 }
    );
  }

  const { audioBase64, mimeType, locale, voiceReply, history = [] } = parsed.data;
  const cleanBase64 = audioBase64.includes(",") ? audioBase64.split(",").pop() || "" : audioBase64;
  const cleanMime = mimeType.split(";")[0].trim() || "audio/webm";

  const keys = await getWorkspaceProviderKeys(workspaceId);
  const googleKeys = keys.filter((k) => k.provider === "google");

  // Also check admin-allowed system Gemini key strictly via zero-cache quota check
  let envFallbackKey: string | null = null;
  if (googleKeys.length === 0) {
    const access = await getWorkspaceAiAccessLive(workspaceId);
    if (access.effectiveSource === "blocked_no_key") {
      return NextResponse.json(
        {
          error: "NO_API_KEY",
          message:
            locale === "bn"
              ? "সরাসরি ভয়েস কথোপকথনের জন্য Settings-এ একটি সক্রিয় AI API Key যোগ করুন।"
              : "Add an active AI API key under Settings for direct voice chat.",
        },
        { status: 403 }
      );
    }
    if (access.effectiveSource === "blocked_quota") {
      return NextResponse.json(
        {
          error: "DAILY_QUOTA_EXCEEDED",
          message:
            locale === "bn"
              ? "আজকের অ্যাডমিন API কোটা শেষ হয়েছে। Settings-এ নিজের AI API Key যোগ করুন।"
              : "Daily admin API quota reached. Add your own AI API key in Settings.",
        },
        { status: 429 }
      );
    }
    envFallbackKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || null;
  }

  const candidates = [
    ...googleKeys.map((k) => ({
      apiKey: k.apiKey,
      model: k.model || "gemini-flash-lite-latest",
    })),
    ...(envFallbackKey ? [{ apiKey: envFallbackKey, model: "gemini-flash-lite-latest" }] : []),
  ];

  if (candidates.length === 0) {
    return NextResponse.json(
      {
        error: "GEMINI_KEY_REQUIRED",
        message:
          locale === "bn"
            ? "সরাসরি অডিও বুঝতে একটি অডিও-সাপোর্টেড AI API Key প্রয়োজন (Settings → AI Provider)।"
            : "An audio-capable AI API key is required for direct voice input.",
      },
      { status: 403 }
    );
  }

  const systemInstruction =
    locale === "bn"
      ? [
          "তুমি Omnichat-এর বুদ্ধিমান ব্যক্তিগত AI এজেন্ট ('AI ভাই')।",
          "ব্যবহারকারীর অডিও শুনে কেবল নিচের JSON ফরম্যাটে দ্রুত ও সংক্ষিপ্ত উত্তর দাও:",
          '{"transcript": "ব্যবহারকারী যা বলেছেন", "reply": "স্বাভাবিক ও সংক্ষিপ্ত উত্তর"}',
          voiceReply
            ? "reply হবে ১-২ বাক্যে, মার্কডাউন ছাড়া ও কথোপকথনমূলক।"
            : "সাইলেন্ট মোড: reply সংক্ষিপ্ত ও কাজের মতো রাখো।",
          "কোনো কথা না শোনা গেলে transcript খালি রাখো (\"\")।",
        ].join("\n")
      : [
          "You are Omnichat's personal AI voice agent.",
          'Return ONLY valid JSON: {"transcript": "words heard", "reply": "short natural spoken reply"}',
          "If no speech is heard, return empty transcript.",
        ].join("\n");

  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    {
      role: "user",
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: cleanBase64,
          },
        },
        {
          text:
            locale === "bn"
              ? "উপরের অডিওটি শুনে JSON ফরম্যাটে transcript এবং reply দাও।"
              : "Listen to the audio above and return JSON with transcript and reply.",
        },
      ],
    },
  ];

  let lastErr = "VOICE_API_FAILED";
  for (const cand of candidates) {
    const modelsToTry = Array.from(
      new Set([cand.model, "gemini-flash-lite-latest", "gemini-2.5-flash"])
    );
    for (const model of modelsToTry) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cand.apiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.35,
              maxOutputTokens: 220,
            },
          }),
          signal: AbortSignal.timeout(12_000),
        });

        const data = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };

        if (!res.ok) {
          lastErr = data?.error?.message || `HTTP ${res.status}`;
          continue;
        }

        const rawText = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
        let transcript = "";
        let reply = "";
        try {
          const obj = JSON.parse(rawText) as { transcript?: string; reply?: string };
          transcript = String(obj.transcript ?? "").trim();
          reply = String(obj.reply ?? "").trim();
        } catch {
          reply = rawText;
        }

        return NextResponse.json({
          ok: true,
          transcript,
          reply,
          model,
        });
      } catch (err) {
        lastErr = err instanceof Error ? err.message : "VOICE_FETCH_ERROR";
      }
    }
  }

  return NextResponse.json(
    {
      error: "VOICE_FAILED",
      message:
        locale === "bn"
          ? `অডিও প্রসেস করা যায়নি (${lastErr.slice(0, 120)})। আবার চেষ্টা করুন।`
          : `Could not process audio (${lastErr.slice(0, 120)}).`,
    },
    { status: 502 }
  );
}
