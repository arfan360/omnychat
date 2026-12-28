import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { authRefreshTokens, users } from "@/db/schema.auth";
import { withSystemContext } from "@/lib/db/rls-context";

const COOKIE_NAME = "omnichat_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days (browser HttpOnly cookie)
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 15; // 15 minutes (short-lived Bearer token)
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days (revocable, SHA-256 hashed in DB)

function getSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error(
      "SESSION_SECRET is not set. Generate one with `openssl rand -base64 32` " +
        "and set it as a server-only environment variable."
    );
  }
  return new TextEncoder().encode(secret);
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export interface SessionPayload {
  userId: string;
  email: string;
  [key: string]: unknown;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  refreshExpiresAt: string;
}

export async function createSession(payload: SessionPayload) {
  const token = await new SignJWT({ ...payload, typ: "cookie" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSecret());

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

/** Issues a short-lived (15m) signed JWT access token for native/API Bearer auth. */
export async function createAccessToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ userId: payload.userId, email: payload.email, typ: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getSecret());
}

/** Issues a random opaque refresh token and stores ONLY its SHA-256 hash in Postgres. */
export async function createRefreshToken(
  userId: string,
  deviceLabel?: string | null
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = `ocr_${crypto.randomBytes(32).toString("base64url")}`;
  const tokenHash = hashRefreshToken(rawToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
  const safeLabel = deviceLabel ? deviceLabel.trim().slice(0, 80) : null;

  await withSystemContext(async (tx) => {
    await tx.insert(authRefreshTokens).values({
      userId,
      tokenHash,
      deviceLabel: safeLabel,
      expiresAt,
    });
  });

  return { rawToken, expiresAt };
}

export async function issueTokenPair(
  payload: SessionPayload,
  deviceLabel?: string | null
): Promise<TokenPair> {
  const [accessToken, refresh] = await Promise.all([
    createAccessToken(payload),
    createRefreshToken(payload.userId, deviceLabel),
  ]);

  return {
    accessToken,
    refreshToken: refresh.rawToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshExpiresAt: refresh.expiresAt.toISOString(),
  };
}

/**
 * Atomically verifies an active (unexpired, unrevoked) refresh token, revokes it
 * (rotation prevents replay attacks), and returns a fresh access + refresh pair.
 */
export async function rotateRefreshToken(
  rawToken: string,
  deviceLabel?: string | null
): Promise<{ user: SessionPayload; tokens: TokenPair } | null> {
  const trimmed = rawToken.trim();
  if (!trimmed || !trimmed.startsWith("ocr_")) return null;
  const tokenHash = hashRefreshToken(trimmed);
  const now = new Date();

  const matchedUser = await withSystemContext(async (tx) => {
    const [revoked] = await tx
      .update(authRefreshTokens)
      .set({ revokedAt: now, lastUsedAt: now })
      .where(
        and(
          eq(authRefreshTokens.tokenHash, tokenHash),
          isNull(authRefreshTokens.revokedAt),
          gt(authRefreshTokens.expiresAt, now)
        )
      )
      .returning({
        userId: authRefreshTokens.userId,
        deviceLabel: authRefreshTokens.deviceLabel,
      });

    if (!revoked) return null;

    const [user] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, revoked.userId))
      .limit(1);

    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      deviceLabel: deviceLabel ?? revoked.deviceLabel,
    };
  });

  if (!matchedUser) return null;

  const tokens = await issueTokenPair(
    { userId: matchedUser.userId, email: matchedUser.email },
    matchedUser.deviceLabel
  );

  return {
    user: { userId: matchedUser.userId, email: matchedUser.email },
    tokens,
  };
}

/** Revokes one specific refresh token by its raw value (idempotent). */
export async function revokeRefreshToken(rawToken: string): Promise<boolean> {
  const trimmed = rawToken.trim();
  if (!trimmed) return false;
  const tokenHash = hashRefreshToken(trimmed);
  const now = new Date();

  return withSystemContext(async (tx) => {
    const updated = await tx
      .update(authRefreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(authRefreshTokens.tokenHash, tokenHash), isNull(authRefreshTokens.revokedAt)))
      .returning({ id: authRefreshTokens.id });
    return updated.length > 0;
  });
}

/** Revokes every active refresh token belonging to `userId` (logout all devices). */
export async function revokeAllUserRefreshTokens(userId: string): Promise<number> {
  const now = new Date();
  return withSystemContext(async (tx) => {
    const updated = await tx
      .update(authRefreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(authRefreshTokens.userId, userId), isNull(authRefreshTokens.revokedAt)))
      .returning({ id: authRefreshTokens.id });
    return updated.length;
  });
}

async function verifySignedToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (typeof payload.userId !== "string" || typeof payload.email !== "string") {
      return null;
    }
    return { userId: payload.userId, email: payload.email };
  } catch {
    return null; // expired/invalid/tampered — never trust it
  }
}

function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

/**
 * Unified server-side session read — the ONLY source of authenticated identity.
 * Checks `Authorization: Bearer <accessToken>` first (for native Android/iOS/Desktop),
 * then falls back to the `HttpOnly` signed session cookie (for Web/PWA).
 */
export async function getSession(request?: Request): Promise<SessionPayload | null> {
  let authHeader: string | null = null;
  if (request) {
    authHeader = request.headers.get("authorization");
  } else {
    try {
      const hdrs = await headers();
      authHeader = hdrs.get("authorization");
    } catch {
      authHeader = null;
    }
  }

  const bearer = extractBearerToken(authHeader);
  if (bearer) {
    return verifySignedToken(bearer);
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  return verifySignedToken(token);
}

/** Edge-safe variant for middleware/proxy (cookie header value only). */
export async function getSessionFromCookieHeader(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  return verifySignedToken(token);
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
