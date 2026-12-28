import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rotateRefreshToken } from "@/lib/auth/session";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";

const RefreshSchema = z.object({
  refreshToken: z.string().min(10).max(256),
  deviceLabel: z.string().max(80).optional(),
});

/**
 * POST /api/auth/refresh
 * Rotates an active (unexpired, unrevoked) refresh token and returns a new
 * short-lived Bearer access token + fresh refresh token.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = RefreshSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const rotated = await rotateRefreshToken(parsed.data.refreshToken, parsed.data.deviceLabel);
  if (!rotated) {
    return NextResponse.json(
      { error: "INVALID_OR_REVOKED_REFRESH_TOKEN" },
      { status: 401 }
    );
  }

  return NextResponse.json({
    ok: true,
    user: {
      id: rotated.user.userId,
      email: rotated.user.email,
      isSuperAdmin: isSuperAdminEmail(rotated.user.email),
    },
    ...rotated.tokens,
  });
}
