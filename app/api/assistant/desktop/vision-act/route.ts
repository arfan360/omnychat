import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { consumeAdminApiQuotaAtomic, getWorkspaceAiAccessLive } from "@/lib/ai/admin-api-access";

const VisionActSchema = z.object({
  goal: z.string().trim().min(1).max(600),
  screenshotDataUrl: z
    .string()
    .min(100)
    .max(500_000)
    .refine((v) => v.startsWith("data:image/jpeg;base64,"), "Must be compressed JPEG data URL"),
  imageWidth: z.number().int().min(100).max(4096).default(1280),
  imageHeight: z.number().int().min(100).max(4096).default(720),
  stepIndex: z.number().int().min(0).max(10).default(0),
  history: z.array(z.string().max(240)).max(8).optional(),
});

const VisionActionOutputSchema = z.object({
  action: z.enum(["click", "double_click", "right_click", "type", "key", "scroll", "done", "abort"]),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  text: z.string().max(400).optional(),
  key: z.string().max(32).optional(),
  direction: z.enum(["up", "down"]).optional(),
  amount: z.number().int().min(60).max(1200).optional(),
  reason: z.string().max(240).default(""),
});

/**
 * POST /api/assistant/desktop/vision-act
 *
 * Lightweight Vision -> Action step planner for `companion.mjs` (Zero heavy Playwright/DB).
 * Receives a compressed 720p JPEG screenshot + user goal, asks the workspace's own BYOK
 * Gemini key for the SINGLE next safe mouse/keyboard action, and returns validated JSON.
 */
export async function POST(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const parsed = VisionActSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const { goal, screenshotDataUrl, imageWidth, imageHeight, stepIndex, history = [] } = parsed.data;
  const base64 = screenshotDataUrl.split(",").pop() || "";

  const keys = await getWorkspaceProviderKeys(caller.workspaceId);
  const googleKeys = keys.filter((k) => k.provider === "google");

  let envFallbackKey: string | null = null;
  if (googleKeys.length === 0) {
    const access = await getWorkspaceAiAccessLive(caller.workspaceId);
    if (access.effectiveSource === "blocked_no_key") {
      return NextResponse.json({ error: "NO_API_KEY" }, { status: 403 });
    }
    if (access.effectiveSource === "blocked_quota") {
      return NextResponse.json({ error: "DAILY_QUOTA_EXCEEDED" }, { status: 429 });
    }
    const sysKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || null;
    if (sysKey && access.effectiveSource === "admin_system") {
      const q = await consumeAdminApiQuotaAtomic(caller.workspaceId);
      if (!q.allowed) {
        return NextResponse.json({ error: q.reason }, { status: q.reason === "DAILY_QUOTA_EXCEEDED" ? 429 : 403 });
      }
      envFallbackKey = sysKey;
    }
  }

  const candidates = [
    ...googleKeys.map((k) => ({ apiKey: k.apiKey, model: k.model || "gemini-flash-lite-latest" })),
    ...(envFallbackKey ? [{ apiKey: envFallbackKey, model: "gemini-flash-lite-latest" }] : []),
  ];

  if (candidates.length === 0) {
    return NextResponse.json({ error: "GEMINI_KEY_REQUIRED" }, { status: 403 });
  }

  const systemPrompt = [
    "You are a precise Desktop Vision & Control planner controlling a Windows PC.",
    `Screenshot dimensions are ${imageWidth}x${imageHeight} pixels (origin 0,0 top-left).`,
    "Return ONLY valid JSON matching ONE of these actions:",
    '  {"action":"click","x":640,"y":360,"reason":"..."}',
    '  {"action":"double_click","x":640,"y":360,"reason":"..."}',
    '  {"action":"right_click","x":640,"y":360,"reason":"..."}',
    '  {"action":"type","text":"hello","reason":"..."}',
    '  {"action":"key","key":"ENTER","reason":"..."}  (allowed keys: ENTER,TAB,ESC,BACKSPACE,SPACE,UP,DOWN,LEFT,RIGHT,HOME,END,PGUP,PGDN,CTRL+L,CTRL+A,CTRL+C,CTRL+V,CTRL+T,CTRL+W)',
    '  {"action":"scroll","direction":"down","amount":480,"reason":"..."}',
    '  {"action":"done","reason":"Goal already achieved"}',
    '  {"action":"abort","reason":"Unsafe or blocked (e.g. password/payment/delete prompt)"}',
    "Safety rule: ALWAYS return 'abort' before entering passwords, credit cards, deleting files, sending money, or clicking irreversible confirmations.",
    "Pick ONE minimal accurate next step only.",
  ].join("\n");

  const histText =
    history.length > 0 ? `\nPrevious steps:\n${history.map((h, i) => `${i + 1}. ${h}`).join("\n")}` : "";

  const deadlineAt = Date.now() + 20_000;
  let lastErr = "VISION_API_FAILED";

  for (const cand of candidates) {
    const models = Array.from(
      new Set([cand.model, "gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"])
    );
    for (const model of models) {
      const remaining = deadlineAt - Date.now();
      if (remaining <= 1500) break;
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cand.apiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType: "image/jpeg", data: base64 } },
                  { text: `Goal: ${goal}\nCurrent step index: ${stepIndex}${histText}\nReturn JSON for the single next action.` },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.1,
              maxOutputTokens: 250,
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

        const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "")
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, "")
          .trim();

        const obj = JSON.parse(raw);
        const validated = VisionActionOutputSchema.safeParse(obj);
        if (!validated.success) {
          lastErr = "INVALID_VISION_ACTION_JSON";
          continue;
        }

        const act = validated.data;
        if (typeof act.x === "number") act.x = Math.max(0, Math.min(imageWidth - 1, Math.round(act.x)));
        if (typeof act.y === "number") act.y = Math.max(0, Math.min(imageHeight - 1, Math.round(act.y)));

        return NextResponse.json({ ok: true, step: act, model });
      } catch (err) {
        lastErr = err instanceof Error ? err.message : "VISION_FETCH_ERROR";
      }
    }
  }

  return NextResponse.json({ error: "VISION_FAILED", message: lastErr.slice(0, 140) }, { status: 502 });
}
