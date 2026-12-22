import { NextRequest, NextResponse } from "next/server";
import { Receiver } from "@upstash/qstash";
import { processMessageJob } from "@/lib/ai/process-message-job";

/**
 * Target endpoint for Upstash QStash callbacks.
 *
 * Verifies the Upstash-Signature header via @upstash/qstash's Receiver
 * when QSTASH_CURRENT_SIGNING_KEY is configured. This has been written
 * against Upstash's documented verification contract but never
 * exercised against a real signed request — there is no live QStash
 * instance in this build to generate one. Without the signing key
 * configured, the route refuses the request rather than silently
 * skipping verification, so it fails closed in production if
 * misconfigured instead of accepting unsigned/forged job payloads.
 */
export async function POST(request: NextRequest) {
  const signingKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
  const bodyText = await request.text();

  if (signingKey) {
    const signature = request.headers.get("upstash-signature");
    if (!signature) {
      return NextResponse.json({ error: "Missing Upstash-Signature header" }, { status: 401 });
    }
    const receiver = new Receiver({ currentSigningKey: signingKey, nextSigningKey: nextSigningKey ?? "" });
    const valid = await receiver
      .verify({ signature, body: bodyText })
      .then(() => true)
      .catch(() => false);
    if (!valid) {
      return NextResponse.json({ error: "Invalid QStash signature" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    // Fail closed in production — never accept unsigned job payloads
    return NextResponse.json(
      { error: "Queue signing key is not configured on this server." },
      { status: 503 }
    );
  } else {
    // Local dev convenience only; blocked automatically in production
    console.warn(
      "[queue] QSTASH_CURRENT_SIGNING_KEY not set — accepting unsigned request in development only."
    );
  }

  const job = JSON.parse(bodyText);
  if (!job?.workspaceId || !job?.conversationId || !job?.agentId) {
    return NextResponse.json({ error: "Malformed job payload" }, { status: 400 });
  }

  await processMessageJob(job);
  return NextResponse.json({ processed: true });
}
