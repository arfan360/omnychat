import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  destroySession,
  getSession,
  revokeAllUserRefreshTokens,
  revokeRefreshToken,
} from "@/lib/auth/session";

const RevokeSchema = z.object({
  refreshToken: z.string().min(10).max(256).optional(),
  allDevices: z.boolean().optional(),
});

/**
 * POST /api/auth/revoke
 * Revokes a single refresh token (sign out one device) or all refresh tokens
 * belonging to the authenticated user (sign out all devices).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = RevokeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  if (parsed.data.allDevices) {
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }
    const revokedCount = await revokeAllUserRefreshTokens(session.userId);
    await destroySession();
    return NextResponse.json({ ok: true, revokedCount, allDevices: true });
  }

  if (!parsed.data.refreshToken) {
    return NextResponse.json({ error: "REFRESH_TOKEN_REQUIRED" }, { status: 400 });
  }

  const revoked = await revokeRefreshToken(parsed.data.refreshToken);
  return NextResponse.json({ ok: true, revoked });
}
