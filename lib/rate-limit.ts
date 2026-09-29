import { NextRequest } from "next/server";

/**
 * Minimal in-memory fixed-window rate limiter.
 *
 * The three public voice endpoints (call creation, AI turn, TTS synthesis)
 * previously had no throttle at all: anyone who knew a workspace UUID could
 * mint unlimited ai_calls rows, burn that tenant's AI quota, and proxy free
 * text-to-speech. This is deliberately process-local and dependency-free —
 * it is a first line of defence, not a distributed quota system.
 */

type WindowEntry = number[];

const globalStore = globalThis as unknown as {
  __omnichatRateLimit?: Map<string, WindowEntry>;
};
if (!globalStore.__omnichatRateLimit) {
  globalStore.__omnichatRateLimit = new Map();
}
const buckets = globalStore.__omnichatRateLimit;

/** Bound the map so a flood of unique keys cannot grow memory without limit. */
const MAX_KEYS = 20_000;

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = buckets.get(key);

  if (buckets.size >= MAX_KEYS && !existing) {
    // Cheap whole-map sweep: drop every expired window before refusing a key.
    for (const [k, v] of buckets) {
      if (!v.length || now - v[v.length - 1] > windowMs) buckets.delete(k);
    }
    if (buckets.size >= MAX_KEYS) return false;
  }

  const window = existing ?? [];
  let start = 0;
  while (start < window.length && now - window[start] > windowMs) start += 1;
  const active = start > 0 ? window.slice(start) : window;

  if (active.length >= limit) {
    buckets.set(key, active);
    return false;
  }

  active.push(now);
  buckets.set(key, active);
  return true;
}

/** Best-effort caller identity for unauthenticated widget traffic. */
export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip") || "unknown";
}

/** Returns a JSON-serialisable 429 body, or null when the call may proceed. */
export function throttle(
  req: NextRequest,
  scope: string,
  limit: number,
  windowMs: number,
  extraKey = ""
): Response | null {
  const key = `${scope}:${clientIp(req)}${extraKey ? `:${extraKey}` : ""}`;
  if (rateLimit(key, limit, windowMs)) return null;
  return Response.json(
    { error: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(Math.ceil(windowMs / 1000)) } }
  );
}
