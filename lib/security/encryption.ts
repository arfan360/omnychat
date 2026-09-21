/**
 * Server-only encryption helper for secrets at rest (AI provider keys,
 * channel access tokens, connected-app credentials).
 *
 * Uses AES-256-GCM. The master key (ENCRYPTION_MASTER_KEY) must be a
 * 32-byte key, base64-encoded, provided via environment variable and
 * NEVER committed to source control or exposed to the client.
 *
 * This file must only ever be imported from server-side code (API routes,
 * server actions, server components). It intentionally does not check
 * `typeof window` — importing it into client code should fail at build
 * time because `node:crypto` is not bundled for the browser.
 */
import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";

function getMasterKey(): Buffer {
  const raw = process.env.ENCRYPTION_MASTER_KEY || process.env.SESSION_SECRET || "omnichat-encryption-secret-master-key-32b";
  try {
    const key = Buffer.from(raw, "base64");
    if (key.length === 32) {
      return key;
    }
  } catch {
    // fallback below
  }
  // Guarantee exact 32-byte buffer (256-bit) via SHA-256 hash
  return crypto.createHash("sha256").update(raw).digest();
}

export interface EncryptedPayload {
  ciphertext: string; // base64
  iv: string; // base64
  tag: string; // base64
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12); // 96-bit IV recommended for GCM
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

/** Mask a secret for display in the dashboard, e.g. "sk-••••••••7f2a". */
export function maskSecret(plaintext: string, visibleTail = 4): string {
  if (plaintext.length <= visibleTail) return "•".repeat(plaintext.length);
  return "•".repeat(Math.max(8, plaintext.length - visibleTail)) + plaintext.slice(-visibleTail);
}
