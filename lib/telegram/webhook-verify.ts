import crypto from "node:crypto";

/**
 * Telegram authenticates webhooks by having you choose a secret token
 * when registering the webhook (see setTelegramWebhook), which Telegram
 * then echoes back on every call in the `X-Telegram-Bot-Api-Secret-Token`
 * header. Verification is a constant-time string comparison against the
 * value stored for that channel — not an HMAC over the body like Meta's
 * webhooks, because Telegram's model is simpler by design.
 */
export function verifyTelegramSecretToken(
  headerValue: string | null,
  expectedSecretToken: string
): boolean {
  if (!headerValue) return false;
  const a = Buffer.from(headerValue);
  const b = Buffer.from(expectedSecretToken);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
