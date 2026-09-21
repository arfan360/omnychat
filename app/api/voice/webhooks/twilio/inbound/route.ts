import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiPhoneNumbers } from "@/db/schema.voice";
import { decryptSecret } from "@/lib/security/encryption";
import { createTwilioProvider } from "@/lib/telephony/providers/twilio";

/**
 * Twilio inbound call webhook. Resolves the called number to a tenant
 * (never trusts anything else in the request as a tenant claim),
 * verifies the request actually came from Twilio, and responds with
 * TwiML.
 *
 * IMPORTANT — honest scope limit: this returns a simple TwiML <Say> +
 * <Record> response, NOT a live realtime AI voice conversation. Wiring
 * an actual bidirectional audio stream (Twilio <Connect><Stream> to a
 * realtime WebSocket gateway, per the spec's "Realtime Voice Gateway"
 * section 7) is a materially larger piece of infrastructure — a
 * long-lived WebSocket service separate from these serverless routes —
 * that has NOT been built in this pass. This webhook proves the
 * tenant-resolution and signature-verification path end to end; it does
 * not yet connect a live call to the AI. See AGENT.md for the concrete
 * next step.
 */
export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const toNumber = String(formData.get("To") ?? "");

  if (!toNumber) {
    return twiml(`<Response><Say>Configuration error.</Say></Response>`, 400);
  }

  // Tenant resolution: purely from the dialed number, matched against
  // what's actually stored — never from a caller-supplied header/param.
  const numbers = await db.select().from(aiPhoneNumbers); // small table; direct scan is fine at this scale
  const record = numbers.find((n) => n.phoneNumber === toNumber);

  if (!record || !record.encryptedCredentials || !record.credentialsIv || !record.credentialsTag) {
    return twiml(`<Response><Say>This number is not configured yet.</Say></Response>`, 200);
  }

  const credentialsJson = decryptSecret({
    ciphertext: record.encryptedCredentials, iv: record.credentialsIv, tag: record.credentialsTag,
  });
  const credentials = JSON.parse(credentialsJson) as { accountSid: string; authToken: string };

  const provider = createTwilioProvider();
  const signatureValid = provider.verifyWebhookSignature({
    rawBody: JSON.stringify(Object.fromEntries(formData.entries())),
    headers: request.headers,
    credentials,
  });

  if (!signatureValid) {
    return twiml(`<Response><Say>Request could not be verified.</Say></Response>`, 401);
  }

  if (!record.inboundEnabled) {
    return twiml(`<Response><Say>This number is not currently accepting calls.</Say></Response>`, 200);
  }

  // Honest placeholder response — real-time AI streaming is not wired
  // yet (see doc-comment above). This at least proves signature
  // verification + tenant resolution work end to end against Twilio's
  // real request shape.
  return twiml(
    `<Response><Say>Thanks for calling. Our AI voice agent for phone calls is being finished — please try our website or WhatsApp for now.</Say></Response>`,
    200
  );
}

function twiml(body: string, status: number) {
  return new NextResponse(body, { status, headers: { "content-type": "text/xml" } });
}
