/**
 * Server-only encryption helper for secrets at rest (AI provider keys,
 * channel access tokens, connected-app credentials).
 *
 * Uses AES-256-GCM. Requires ENCRYPTION_MASTER_KEY (32-byte base64 or passphrase
 * hashed via SHA-256) in the server environment. No hardcoded fallback keys are
 * kept in source control — fails closed if misconfigured.
 */
import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";

function getMasterKey(): Buffer {
  const raw = process.env.ENCRYPTION_MASTER_KEY;
  if (!raw) {
    throw new Error(
      "ENCRYPTION_MASTER_KEY is not set. Set a strong 32-byte base64 key in your server environment."
    );
  }
  try {
    const key = Buffer.from(raw, "base64");
    if (key.length === 32) {
      return key;
    }
  } catch {
    // Derive 32-byte key below
  }
  return crypto.createHash("sha256").update(raw).digest();
}

export interface EncryptedPayload {
  ciphertext: string; // base64
  iv: string; // base64
  tag: string; // base64
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
  };
}

export function decryptSecret(payload: EncryptedPayload): string {
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

/** Mask a secret for display in the dashboard, e.g. "••••••••7f2a". */
export function maskSecret(plaintext: string, visibleTail = 4): string {
  if (plaintext.length <= visibleTail) return "•".repeat(plaintext.length);
  return "•".repeat(Math.max(8, plaintext.length - visibleTail)) + plaintext.slice(-visibleTail);
}
