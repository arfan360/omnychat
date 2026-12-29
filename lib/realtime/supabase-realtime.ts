import { EventEmitter } from "node:events";

/**
 * Lightweight Dual-Mode Realtime Bus (Zero External Dependencies).
 *
 * 1. Always emits immediately on the local in-process SSE bus so Web/Mobile/PC
 *    clients connected to `/api/assistant/tasks/stream` receive instant push.
 * 2. When `NEXT_PUBLIC_SUPABASE_URL` + (`SUPABASE_SERVICE_ROLE_KEY` or
 *    `NEXT_PUBLIC_SUPABASE_ANON_KEY`) are configured, also broadcasts directly
 *    to Supabase Realtime Broadcast REST API (free tier, multi-instance safe).
 */

export type AgentRealtimeEventType =
  | "task.created"
  | "task.updated"
  | "kill_switch"
  | "audio_mode"
  | "device.heartbeat"
  | "overlay.control";

export interface AgentRealtimeEvent {
  type: AgentRealtimeEventType;
  workspaceId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

type RealtimeListener = (event: AgentRealtimeEvent) => void;

const globalForBus = globalThis as unknown as {
  __omnichatAgentBus?: EventEmitter;
};

function getBus(): EventEmitter {
  if (!globalForBus.__omnichatAgentBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalForBus.__omnichatAgentBus = emitter;
  }
  return globalForBus.__omnichatAgentBus;
}

export function getRealtimeChannelName(workspaceId: string): string {
  return `omnichat-agent:${workspaceId}`;
}

export function isSupabaseRealtimeConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(url && key);
}

export function subscribeWorkspaceEvents(
  workspaceId: string,
  listener: RealtimeListener
): () => void {
  const bus = getBus();
  const channel = getRealtimeChannelName(workspaceId);
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}

/** Publishes an event instantaneously to local SSE listeners and Supabase Realtime (if configured). */
export async function publishWorkspaceEvent(
  workspaceId: string,
  type: AgentRealtimeEventType,
  payload: Record<string, unknown> = {}
): Promise<{ mode: "supabase+sse" | "sse" }> {
  const event: AgentRealtimeEvent = {
    type,
    workspaceId,
    timestamp: new Date().toISOString(),
    payload,
  };

  // 1. Instant local SSE broadcast
  getBus().emit(getRealtimeChannelName(workspaceId), event);

  // 2. Supabase Realtime Broadcast REST API (free-tier, zero extra SDK)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return { mode: "sse" };
  }

  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: getRealtimeChannelName(workspaceId),
            event: type,
            payload: event,
          },
        ],
      }),
      signal: AbortSignal.timeout(4000),
    });
    return { mode: "supabase+sse" };
  } catch {
    return { mode: "sse" };
  }
}
