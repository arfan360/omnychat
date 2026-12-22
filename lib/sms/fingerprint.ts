import { createHash } from "crypto";

/**
 * lib/sms/fingerprint.ts
 *
 * Deterministic duplicate-prevention fingerprint for SMS messages.
 * The SHA-256 hash of (sender + receiver + smsTimestampMs + normalizedBody)
 * is stored in sms_transaction_sources.sms_fingerprint with a UNIQUE index.
 *
 * Any attempt to insert the same SMS twice will violate the unique constraint
 * and be silently ignored (ON CONFLICT DO NOTHING), so re-running an import
 * never creates duplicate transactions.
 */

export interface SmsForFingerprint {
  sender: string;
  receiver: string;
  smsTimestamp: number; // Android DATE in milliseconds
  body: string;
}

/**
 * Normalizes an SMS body for fingerprinting:
 * - Lowercase
 * - Collapse whitespace
 * - Remove zero-width characters
 * - Trim
 */
function normalizeBody(body: string): string {
  return body
    .toLowerCase()
    .replace(/[\u200b\u200c\u200d\ufeff]/g, "") // zero-width chars
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns a SHA-256 hex fingerprint for the given SMS.
 * This is used as the UNIQUE key in sms_transaction_sources.
 */
export function smsFingerprintOf(sms: SmsForFingerprint): string {
  const payload = [
    sms.sender ?? "",
    sms.receiver ?? "",
    String(sms.smsTimestamp ?? 0),
    normalizeBody(sms.body),
  ].join("|:|");

  return createHash("sha256").update(payload, "utf8").digest("hex");
}
