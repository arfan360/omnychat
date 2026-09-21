import crypto from "node:crypto";

/**
 * Verifies Meta's X-Hub-Signature-256 header against the raw request body
 * using the workspace-agnostic app secret (FACEBOOK_APP_SECRET). This
 * must be checked BEFORE any payload data is trusted or persisted —
 * without it, anyone could POST fabricated "messages" and have the AI
 * treat them as real customer conversations.
 */
export function verifyFacebookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const appSecret = process.env.FACEBOOK_APP_SECRET;
  if (!appSecret) {
    throw new Error(
      "FACEBOOK_APP_SECRET is not configured. Facebook webhook signature " +
        "verification cannot run without it — refusing to process the event."
    );
  }
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expected = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");
  const provided = signatureHeader.slice("sha256=".length);

  // Constant-time comparison to avoid timing attacks.
  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(provided, "hex");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/** Handles Meta's GET verification handshake when you register the webhook URL. */
export function verifySubscriptionChallenge(
  mode: string | null,
  token: string | null,
  challenge: string | null
): string | null {
  const verifyToken = process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && token && verifyToken && token === verifyToken) {
    return challenge;
  }
  return null;
}
