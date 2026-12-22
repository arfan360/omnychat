import crypto from "node:crypto";

/**
 * Generates and verifies workspace-scoped Desktop Helper tokens (`<workspaceId>.<sig>`).
 * Uses HMAC-SHA256 with the server's master secret (fails closed if unconfigured).
 * Zero DB migration required and strictly tenant-isolated.
 */
function getSigningSecret(): string {
  const secret = process.env.DESKTOP_HELPER_SECRET || process.env.ENCRYPTION_MASTER_KEY || process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error(
      "Server secret missing: set ENCRYPTION_MASTER_KEY or SESSION_SECRET in your environment."
    );
  }
  return secret;
}

export function createDesktopHelperToken(workspaceId: string): string {
  const cleanId = workspaceId.trim();
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`desktop-helper:v1:${cleanId}`)
    .digest("base64url");
  return `${cleanId}.${sig}`;
}

export function verifyDesktopHelperToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0) return null;

  const workspaceId = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  if (!/^[a-f0-9-]{8,64}$/i.test(workspaceId) || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(`desktop-helper:v1:${workspaceId}`)
      .digest("base64url");

    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length) return null;
    if (!crypto.timingSafeEqual(a, b)) return null;
    return workspaceId;
  } catch {
    return null;
  }
}
