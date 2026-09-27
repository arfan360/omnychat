import { NextRequest, NextResponse } from "next/server";

interface SignalItem {
  id: string;
  sender: "agent" | "customer";
  type: "offer" | "answer" | "candidate" | "leave";
  data: unknown;
  timestamp: number;
}

// In-memory global store to survive HMR in dev and share across requests in Node
const globalSignals = globalThis as unknown as {
  _webrtcSignals?: Map<string, SignalItem[]>;
};
if (!globalSignals._webrtcSignals) {
  globalSignals._webrtcSignals = new Map<string, SignalItem[]>();
}
const signalStore = globalSignals._webrtcSignals;

// Periodically clean up calls older than 10 minutes
function cleanupOldCalls() {
  const now = Date.now();
  for (const [callId, signals] of signalStore.entries()) {
    const recent = signals.filter((s) => now - s.timestamp < 600000);
    if (recent.length === 0) {
      signalStore.delete(callId);
    } else {
      signalStore.set(callId, recent);
    }
  }
}

/**
 * GET /api/voice/webrtc/signal?callId=...&role=agent|customer&since=timestamp
 * Polls for new signals sent by the OTHER peer.
 */
export async function GET(req: NextRequest) {
  cleanupOldCalls();

  const { searchParams } = new URL(req.url);
  const callId = searchParams.get("callId");
  const role = searchParams.get("role") as "agent" | "customer" | null;
  const since = Number(searchParams.get("since") || "0");

  if (!callId || !role) {
    return NextResponse.json({ error: "Missing callId or role" }, { status: 400 });
  }

  const allSignals = signalStore.get(callId) || [];
  // Return signals sent by the counterpart
  const targetSender = role === "agent" ? "customer" : "agent";
  const newSignals = allSignals.filter(
    (s) => s.sender === targetSender && s.timestamp >= since
  );

  return NextResponse.json({
    signals: newSignals,
    serverTime: Date.now(),
  });
}

/**
 * POST /api/voice/webrtc/signal
 * Sends offer, answer, ice-candidate, or leave signal.
 */
export async function POST(req: NextRequest) {
  cleanupOldCalls();

  const body = await req.json().catch(() => ({}));
  const { callId, role, type, data } = body;

  if (!callId || !role || !type) {
    return NextResponse.json({ error: "Missing signal parameters" }, { status: 400 });
  }

  const signalItem: SignalItem = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sender: role as "agent" | "customer",
    type,
    data,
    timestamp: Date.now(),
  };

  const current = signalStore.get(callId) || [];
  current.push(signalItem);
  signalStore.set(callId, current);

  // If leaving, keep for short while then purge
  if (type === "leave") {
    setTimeout(() => {
      signalStore.delete(callId);
    }, 15000);
  }

  return NextResponse.json({
    success: true,
    signalId: signalItem.id,
    serverTime: signalItem.timestamp,
  });
}
