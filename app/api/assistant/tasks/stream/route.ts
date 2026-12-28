import { NextRequest } from "next/server";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import {
  getRealtimeChannelName,
  isSupabaseRealtimeConfigured,
  subscribeWorkspaceEvents,
} from "@/lib/realtime/supabase-realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/assistant/tasks/stream
 * Lightweight Server-Sent Events (SSE) realtime stream for Web, Mobile & Desktop Companion.
 * Works immediately with ZERO external keys, and coexists cleanly with Supabase Realtime Broadcast.
 */
export async function GET(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent", "viewer"]);
  if (!caller) {
    return new Response(JSON.stringify({ error: "UNAUTHORIZED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // Stream closed
        }
      };

      send("connected", {
        workspaceId: caller.workspaceId,
        channel: getRealtimeChannelName(caller.workspaceId),
        realtimeMode: isSupabaseRealtimeConfigured() ? "supabase+sse" : "sse",
      });

      unsubscribe = subscribeWorkspaceEvents(caller.workspaceId, (evt) => {
        send(evt.type, evt);
      });

      heartbeat = setInterval(() => {
        send("ping", { t: Date.now() });
      }, 20000);

      request.signal.addEventListener("abort", () => {
        if (heartbeat) clearInterval(heartbeat);
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
