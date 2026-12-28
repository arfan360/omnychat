import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, gt } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { devicePairingSessions } from "@/db/schema.agent";
import { aiCallingDevices } from "@/db/schema.voice";
import { withSystemContext, withTenantContext } from "@/lib/db/rls-context";
import { createDesktopHelperToken } from "@/lib/agent-studio/desktop-token";
import { encryptSecret } from "@/lib/security/encryption";

const ApproveSchema = z.object({
  code: z.string().trim().min(6).max(12),
  action: z.enum(["approve", "deny"]).default("approve"),
});

function normalizeSixDigits(code: string): string | null {
  const digits = code.replace(/\D/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * GET /api/pairing/approve?code=482-915
 * Lets the logged-in user preview the requesting device details before clicking Allow.
 */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const raw = request.nextUrl.searchParams.get("code") || "";
  const code = normalizeSixDigits(raw);
  if (!code) return NextResponse.json({ error: "INVALID_CODE" }, { status: 400 });

  const now = new Date();
  const row = await withSystemContext(async (tx) => {
    const [found] = await tx
      .select({
        id: devicePairingSessions.id,
        pairCode: devicePairingSessions.pairCode,
        deviceType: devicePairingSessions.deviceType,
        deviceName: devicePairingSessions.deviceName,
        osPlatform: devicePairingSessions.osPlatform,
        status: devicePairingSessions.status,
        expiresAt: devicePairingSessions.expiresAt,
      })
      .from(devicePairingSessions)
      .where(eq(devicePairingSessions.pairCode, code))
      .orderBy(desc(devicePairingSessions.createdAt))
      .limit(1);
    return found ?? null;
  });

  if (!row) return NextResponse.json({ error: "CODE_NOT_FOUND" }, { status: 404 });
  if (row.status === "pending" && new Date(row.expiresAt) <= now) {
    return NextResponse.json({ error: "CODE_EXPIRED", session: { ...row, status: "expired" } }, { status: 410 });
  }
  return NextResponse.json({ ok: true, session: row });
}

/**
 * POST /api/pairing/approve
 * Requires an authenticated workspace session (Cookie or Bearer).
 * Only after explicit user Allow is a device token created & AES-256-GCM encrypted
 * for single-use pickup by the requesting PC or Android device.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = ApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const code = normalizeSixDigits(parsed.data.code);
  if (!code) {
    return NextResponse.json({ error: "INVALID_CODE" }, { status: 400 });
  }

  const now = new Date();
  const pending = await withSystemContext(async (tx) => {
    const [row] = await tx
      .select()
      .from(devicePairingSessions)
      .where(
        and(
          eq(devicePairingSessions.pairCode, code),
          eq(devicePairingSessions.status, "pending"),
          gt(devicePairingSessions.expiresAt, now)
        )
      )
      .orderBy(desc(devicePairingSessions.createdAt))
      .limit(1);
    return row ?? null;
  });

  if (!pending) {
    return NextResponse.json({ error: "CODE_INVALID_OR_EXPIRED" }, { status: 404 });
  }

  if (parsed.data.action === "deny") {
    await withSystemContext(async (tx) => {
      await tx
        .update(devicePairingSessions)
        .set({
          status: "denied",
          approvedByUserId: session.userId,
          issuedTokenEnc: null,
        })
        .where(and(eq(devicePairingSessions.id, pending.id), eq(devicePairingSessions.status, "pending")));
    });
    return NextResponse.json({ ok: true, status: "denied" });
  }

  // Mint the appropriate device token ONLY after explicit user approval
  let issuedToken: string;
  if (pending.deviceType === "desktop") {
    issuedToken = createDesktopHelperToken(workspaceId);
  } else {
    issuedToken = `dev_${crypto.randomBytes(32).toString("hex")}`;
    await withTenantContext(workspaceId, async (tx) => {
      await tx.insert(aiCallingDevices).values({
        workspaceId,
        deviceName: pending.deviceName,
        deviceType: "android",
        deviceToken: issuedToken,
        status: "offline",
        isActive: true,
      });
    });
  }

  const encrypted = JSON.stringify(encryptSecret(issuedToken));

  const updated = await withSystemContext(async (tx) => {
    const [row] = await tx
      .update(devicePairingSessions)
      .set({
        status: "approved",
        workspaceId,
        approvedByUserId: session.userId,
        issuedTokenEnc: encrypted,
      })
      .where(
        and(
          eq(devicePairingSessions.id, pending.id),
          eq(devicePairingSessions.status, "pending"),
          gt(devicePairingSessions.expiresAt, now)
        )
      )
      .returning({
        id: devicePairingSessions.id,
        deviceType: devicePairingSessions.deviceType,
        deviceName: devicePairingSessions.deviceName,
        status: devicePairingSessions.status,
      });
    return row ?? null;
  });

  if (!updated) {
    return NextResponse.json({ error: "CODE_ALREADY_USED_OR_EXPIRED" }, { status: 409 });
  }

  return NextResponse.json({
    ok: true,
    status: "approved",
    device: updated,
    workspaceName: context.activeWorkspace.name,
  });
}
