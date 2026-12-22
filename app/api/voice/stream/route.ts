import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiCalls } from "@/db/schema.voice";
import { and, desc, eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Real-time Server-Sent Events (SSE) stream for incoming call alerts.
 * Strictly tenant-scoped to the authenticated user's active workspace.
 * Sends updates ONLY when ringing calls actually change + periodic keepalive ping.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return new Response("Unauthorized", { status: 401 });
  }
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return new Response("No workspace", { status: 404 });
  }
  const workspaceId = context.activeWorkspace.id;

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastSnapshot = "";
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const checkCalls = async () => {
        if (closed) return;
        try {
          const calls = await db
            .select({
              id: aiCalls.id,
              startedAt: aiCalls.startedAt,
              status: aiCalls.status,
              source: aiCalls.source,
              transferredTo: aiCalls.transferredTo,
            })
            .from(aiCalls)
            .where(and(eq(aiCalls.workspaceId, workspaceId), eq(aiCalls.status, "transferring")))
            .orderBy(desc(aiCalls.startedAt))
            .limit(5);

          const snap = JSON.stringify(calls.map((c) => `${c.id}:${c.status}:${c.transferredTo ?? ""}`));
          if (snap !== lastSnapshot) {
            lastSnapshot = snap;
            sendEvent("ringing", { calls, workspaceId });
          } else {
            sendEvent("ping", { ts: Date.now() });
          }
        } catch {
          // Keep stream alive across transient errors
        }
      };

      sendEvent("connected", { workspaceId, ts: Date.now() });
      await checkCalls();

      timer = setInterval(() => {
        void checkCalls();
      }, 2000);

      req.signal.addEventListener("abort", () => {
        closed = true;
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
