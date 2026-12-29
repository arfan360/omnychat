import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { consumeAdminApiQuotaAtomic, getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";
import { buildWorkspaceBusinessSnapshot } from "@/lib/ai/workspace-snapshot";
import { queueDesktopQuickAction } from "@/lib/ai/desktop-quick-task";
import {
  detectPcQuickAction,
  detectSpeechLocale,
  extractSearchQuery,
  verifyAiPcAction,
} from "@/lib/voice/assistant-speech";
import { runLiveWebSearch } from "@/lib/ai/tools/web-search";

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
  try {
    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);
  } catch {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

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

  const [keys, businessSnapshot] = await Promise.all([
    getWorkspaceProviderKeys(workspaceId),
    buildWorkspaceBusinessSnapshot(workspaceId, context.activeWorkspace.name, locale),
  ]);
  const googleKeys = keys.filter((k) => k.provider === "google");

  // Also check admin-allowed system Gemini key strictly via atomic zero-cache quota consumption
  let envFallbackKey: string | null = null;
  if (googleKeys.length === 0) {
    const access = await getWorkspaceAiAccessLive(workspaceId);
    if (access.effectiveSource === "blocked_no_key") {
      return NextResponse.json(
        {
          error: "NO_API_KEY",
          fallbackToPreview: true,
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
    const candidateSystemKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || null;
    if (candidateSystemKey && access.effectiveSource === "admin_system") {
      const quota = await consumeAdminApiQuotaAtomic(workspaceId);
      if (!quota.allowed) {
        return NextResponse.json(
          {
            error: quota.reason === "DAILY_QUOTA_EXCEEDED" ? "DAILY_QUOTA_EXCEEDED" : "ADMIN_API_DISABLED",
            message:
              locale === "bn"
                ? quota.reason === "DAILY_QUOTA_EXCEEDED"
                  ? "আজকের অ্যাডমিন API কোটা শেষ হয়েছে। Settings-এ নিজের AI API Key যোগ করুন।"
                  : "অ্যাডমিন API শেয়ারিং বন্ধ আছে। Settings-এ নিজের AI API Key যোগ করুন।"
                : quota.reason === "DAILY_QUOTA_EXCEEDED"
                  ? "Daily admin API quota reached. Add your own AI API key in Settings."
                  : "Admin API sharing is disabled. Add your own AI API key in Settings.",
          },
          { status: quota.reason === "DAILY_QUOTA_EXCEEDED" ? 429 : 403 }
        );
      }
      envFallbackKey = candidateSystemKey;
    }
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
        fallbackToPreview: true,
        message:
          locale === "bn"
            ? "সরাসরি অডিও বুঝতে একটি অডিও-সাপোর্টেড AI API Key প্রয়োজন (Settings → AI Provider)।"
            : "An audio-capable AI API key is required for direct voice input.",
      },
      { status: 403 }
    );
  }

  const systemInstruction = [
    [
      "You are Omnichat's warm, intelligent personal AI voice assistant ('AI ভাই') — converse naturally like Gemini Live.",
      "UNIVERSAL AUTO-LANGUAGE RULE (CRITICAL!):",
      "  - Automatically detect the language of the CURRENT audio clip (Bengali, Banglish, English, Hindi, Urdu, Arabic, Spanish, French, Tamil, etc.).",
      "  - Transcribe `transcript` in the exact language spoken (do NOT force Bengali or English if the user spoke another language).",
      "  - Write `reply` naturally in the EXACT same language the user just spoke! (e.g. Bengali -> Bengali, Banglish -> natural Bengali/Banglish, English -> English, Hindi -> Hindi, Arabic -> Arabic, Urdu -> Urdu).",
      "  - Set `detectedLang` to the BCP-47 short code (e.g. \"bn\", \"en\", \"hi\", \"ar\", \"ur\", \"es\", \"fr\", \"ta\", \"zh\", \"ja\").",
      "REAL CAPABILITIES (NEVER deny them!):",
      "  - You have live web search (`web-search.ts`) AND PC `desktop-helper` control (`open_url`, `open_app`, `screenshot`, `volume`).",
      "  - NEVER say you cannot access Google or browse the web!",
      'RETURN ONLY VALID JSON: {"transcript": "exact words heard in original language", "detectedLang": "bn|en|hi|ar|ur|...", "reply": "short natural spoken reply in the SAME language", "openUrl": null, "openApp": null}',
      "STRICT ANTI-HALLUCINATION ACTION RULES (DO NOT VIOLATE!):",
      "  - NEVER copy `openUrl` or `openApp` from previous conversation history! History is only for conversational context.",
      "  - Set `openUrl` to an exact `https://...` URL ONLY if the user EXPLICITLY asks to open/visit that specific website in the CURRENT audio.",
      "  - Match the EXACT site the user named (e.g. if they say Instagram -> https://www.instagram.com, YouTube -> https://www.youtube.com, Google -> https://www.google.com, etc.). NEVER default to any other site!",
      "  - If the user asks to SEARCH something (e.g. 'search X on Google', 'গুগলে X সার্চ দাও'), set BOTH `openUrl` AND `openApp` to `null` — the server runs live web search automatically!",
      "  - For greetings, normal questions, or capability questions ('can you open Google?'), set BOTH `openUrl` AND `openApp` to `null`.",
      "  - Set `openApp` ONLY to one of `capcut`, `notepad`, `calc`, `chrome`, `edge`, `explorer`, `vscode`, `paint`, `word`, `excel`, `powerpoint`, `telegram`, `discord`, `spotify`, `vlc`, `obs`, `camera`, `taskmgr`, `settings`, `snippingtool`, `canva`, `figma`, `photoshop` when the user explicitly asks to open that app in the CURRENT audio.",
      voiceReply
        ? "Keep `reply` concise (1-3 natural spoken sentences), with no markdown or asterisks."
        : "Silent mode: keep `reply` brief and actionable.",
      "If no clear speech is heard, return empty `transcript` (\"\").",
      "For business orders, revenue, or products, answer accurately from the live snapshot below — never fabricate numbers.",
    ].join("\n"),
    businessSnapshot,
  ]
    .filter(Boolean)
    .join("\n\n");

  // Strictly sanitize alternating roles for Gemini (must start with 'user' and alternate user <-> model)
  // Also strip old PC-open confirmation boilerplate so the LLM does NOT echo previous open_url actions!
  const sanitizedHistory: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
  for (const m of history.slice(-8)) {
    const cleanText = m.content
      .replace(/^🎙️\s*/, "")
      .replace(/\(open_url\)/gi, "")
      .trim();
    if (!cleanText) continue;
    // Skip stale "I opened X" confirmations to prevent action-echo bias on subsequent turns
    if (m.role === "assistant" && /(খোলার কমান্ড|Opening .* in your PC browser)/i.test(cleanText)) {
      continue;
    }
    const role: "user" | "model" = m.role === "assistant" ? "model" : "user";
    const last = sanitizedHistory[sanitizedHistory.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += `\n${cleanText}`;
    } else {
      sanitizedHistory.push({ role, parts: [{ text: cleanText }] });
    }
  }
  while (sanitizedHistory.length > 0 && sanitizedHistory[0].role !== "user") {
    sanitizedHistory.shift();
  }
  // Current turn is 'user', so if sanitizedHistory ends with 'user', drop or merge cleanly
  if (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1].role === "user") {
    sanitizedHistory.pop();
  }

  const contents = [
    ...sanitizedHistory,
    {
      role: "user" as const,
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: cleanBase64,
          },
        },
        {
          text: "Listen carefully to the CURRENT audio clip only. Auto-detect its language, transcribe it, and return JSON with transcript, detectedLang, reply (in the same language), openUrl (null unless explicitly requested in THIS audio), and openApp (null unless explicitly requested in THIS audio).",
        },
      ],
    },
  ];

  const deadlineAt = Date.now() + 22_000;
  let lastErr = "VOICE_API_FAILED";
  for (const cand of candidates) {
    const modelsToTry = Array.from(
      new Set([cand.model, "gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"])
    );
    for (const model of modelsToTry) {
      const remaining = deadlineAt - Date.now();
      if (remaining <= 1500) break;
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
              temperature: 0.4,
              maxOutputTokens: 700,
            },
          }),
          signal: AbortSignal.timeout(Math.min(remaining, 12_000)),
        });

        const data = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };

        if (!res.ok) {
          lastErr = data?.error?.message || `HTTP ${res.status}`;
          continue;
        }

        const rawText = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "")
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, "")
          .trim();

        let transcript = "";
        let reply = "";
        let detectedLang = "";
        let aiOpenUrl = "";
        let aiOpenApp = "";
        try {
          const obj = JSON.parse(rawText) as {
            transcript?: string;
            detectedLang?: string;
            reply?: string;
            openUrl?: string | null;
            openApp?: string | null;
          };
          transcript = String(obj.transcript ?? "").trim();
          reply = String(obj.reply ?? "").trim();
          detectedLang = typeof obj.detectedLang === "string" ? obj.detectedLang.trim().slice(0, 10).toLowerCase() : "";
          if (typeof obj.openUrl === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(obj.openUrl.trim())) {
            aiOpenUrl = obj.openUrl.trim();
          }
          if (
            typeof obj.openApp === "string" &&
            /^(notepad|calc|chrome|edge|explorer|capcut|vscode|paint|word|excel|powerpoint|telegram|discord|spotify|vlc|obs|camera|taskmgr|settings|snippingtool|canva|figma|photoshop)$/i.test(
              obj.openApp.trim()
            )
          ) {
            aiOpenApp = obj.openApp.trim().toLowerCase();
          }
        } catch {
          // Recover fields even if JSON was slightly truncated on long output
          const trMatch = rawText.match(/"transcript"\s*:\s*"((?:\\.|[^"\\])*)"/);
          const rpMatch = rawText.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)/);
          if (trMatch) transcript = trMatch[1].replace(/\\"/g, '"').trim();
          if (rpMatch) reply = rpMatch[1].replace(/\\"/g, '"').trim();
          if (!reply && !rawText.startsWith("{")) reply = rawText;
        }

        const effectiveLang =
          (detectedLang && /^[a-z]{2}(?:-[a-z]{2})?$/.test(detectedLang) ? detectedLang.split("-")[0] : "") ||
          detectSpeechLocale(transcript || reply, locale);
        const replyLocaleForTask: "bn" | "en" = effectiveLang === "bn" ? "bn" : "en";

        // 1. Live Web Search takes strict priority over hallucinated URLs ("গুগলে X সার্চ দাও" / "search X on google")
        const searchQuery = transcript ? extractSearchQuery(transcript) : null;
        if (searchQuery) {
          const sr = await runLiveWebSearch(searchQuery, 4).catch(() => null);
          if (sr && sr.results.length > 0) {
            const summaryUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cand.apiKey)}`;
            const ctxLines = sr.results
              .map((r, idx) => `${idx + 1}. ${r.title}: ${r.snippet} (${r.url})`)
              .join("\n");
            const sRes = await fetch(summaryUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: {
                  parts: [
                    {
                      text: `You are 'AI ভাই'. Read the live web search results below and answer in 1-3 clear, natural sentences in the EXACT same language as the user's question (detected language code: ${effectiveLang}). Never fabricate facts.`,
                    },
                  ],
                },
                contents: [
                  {
                    role: "user",
                    parts: [{ text: `User question: ${transcript}\n\nLive search results:\n${ctxLines}` }],
                  },
                ],
                generationConfig: { temperature: 0.3, maxOutputTokens: 320 },
              }),
              signal: AbortSignal.timeout(8_000),
            }).catch(() => null);
            if (sRes && sRes.ok) {
              const sData = (await sRes.json().catch(() => ({}))) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              };
              const sText = (sData?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
              if (sText) {
                return NextResponse.json({
                  ok: true,
                  transcript,
                  detectedLang: effectiveLang,
                  reply: sText,
                  webSearch: sr,
                  model,
                });
              }
            }
          }
          // Even if DuckDuckGo returned 0 results, do NOT fall through to opening a random site!
          return NextResponse.json({
            ok: true,
            transcript,
            detectedLang: effectiveLang,
            reply:
              reply ||
              (effectiveLang === "bn"
                ? `"${searchQuery}" নিয়ে এই মুহূর্তে লাইভ সার্চ ফলাফল পাওয়া যায়নি। আবার চেষ্টা করুন।`
                : `I searched for "${searchQuery}" but could not retrieve live results right now.`),
            webSearch: sr ?? undefined,
            model,
          });
        }

        // 2. Strict Intent -> PC Task bridge (deterministic parser FIRST, then anti-hallucination verifier!)
        const quickAction =
          (transcript ? detectPcQuickAction(transcript) : null) ||
          (transcript ? verifyAiPcAction(transcript, aiOpenUrl, aiOpenApp) : null);
        if (quickAction) {
          const queued = await queueDesktopQuickAction({
            workspaceId,
            userId: session.userId,
            action: quickAction,
            audioMode: "local",
            locale: replyLocaleForTask,
          }).catch(() => null);
          if (queued) {
            const baseReply = replyLocaleForTask === "bn" ? quickAction.replyBn : quickAction.replyEn;
            const note = queued.killSwitchActive
              ? replyLocaleForTask === "bn"
                ? " (পিসিতে Kill Switch চালু আছে — চালু করতে resume দিন।)"
                : " (PC Kill Switch is active.)"
              : !queued.deviceOnline
                ? replyLocaleForTask === "bn"
                  ? " (পিসিতে companion.mjs চালু থাকলেই সাথে সাথে খুলে যাবে!)"
                  : " (Start companion.mjs on PC to open immediately.)"
                : "";
            return NextResponse.json({
              ok: true,
              transcript,
              detectedLang: effectiveLang,
              reply: `${baseReply}${note}`,
              pcTask: queued.task,
              pcDeviceOnline: queued.deviceOnline,
              model,
            });
          }
        }

        return NextResponse.json({
          ok: true,
          transcript,
          detectedLang: effectiveLang,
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
      fallbackToPreview: true,
      message:
        locale === "bn"
          ? `অডিও প্রসেস করা যায়নি (${lastErr.slice(0, 120)})। আবার চেষ্টা করুন।`
          : `Could not process audio (${lastErr.slice(0, 120)}).`,
    },
    { status: 502 }
  );
}
