import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { devicePairingSessions } from "@/db/schema.agent";
import { withSystemContext } from "@/lib/db/rls-context";
import { decryptSecret, type EncryptedPayload } from "@/lib/security/encryption";

const PollSchema = z.object({
  pollSecret: z.string().min(16).max(200),
});

/**
 * POST /api/pairing/poll
 * Called by the requesting PC companion or Android app holding `pollSecret`.
 * Strictly enforces:
 *   - 5-minute TTL
 *   - Single-use handoff: atomically marks `consumed` and NULLs out `issued_token_enc`
 *     so the token can NEVER be fetched a second time.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = PollSchema.safeParse(body);
  if (!parsed.success || !parsed.data.pollSecret.startsWith("ocp_")) {
    return NextResponse.json({ error: "INVALID_POLL_SECRET" }, { status: 400 });
  }

  const pollSecretHash = crypto
    .createHash("sha256")
    .update(parsed.data.pollSecret.trim())
    .digest("hex");

  const now = new Date();
  const result = await withSystemContext(async (tx) => {
    const [row] = await tx
      .select()
      .from(devicePairingSessions)
      .where(eq(devicePairingSessions.pollSecretHash, pollSecretHash))
      .limit(1);

    if (!row) return { status: "not_found" as const };

    if (row.status === "consumed") {
      return { status: "consumed" as const };
    }
    if (row.status === "denied") {
      return { status: "denied" as const };
    }
    if (new Date(row.expiresAt) <= now) {
      if (row.status === "pending" || row.status === "approved") {
        await tx
          .update(devicePairingSessions)
          .set({ status: "expired", issuedTokenEnc: null })
          .where(eq(devicePairingSessions.id, row.id));
      }
      return { status: "expired" as const };
    }
    if (row.status === "pending") {
      return { status: "pending" as const, expiresAt: row.expiresAt.toISOString() };
    }

    if (row.status === "approved" && row.issuedTokenEnc) {
      // Atomic single-use consume: clear encrypted token immediately
      const [consumed] = await tx
        .update(devicePairingSessions)
        .set({
          status: "consumed",
          consumedAt: now,
          issuedTokenEnc: null,
        })
        .where(
          and(
            eq(devicePairingSessions.id, row.id),
            eq(devicePairingSessions.status, "approved")
          )
        )
        .returning({
          workspaceId: devicePairingSessions.workspaceId,
          deviceType: devicePairingSessions.deviceType,
          deviceName: devicePairingSessions.deviceName,
        });

      if (!consumed) return { status: "consumed" as const };
      const payload = JSON.parse(row.issuedTokenEnc) as EncryptedPayload;
      const token = decryptSecret(payload);
      return {
        status: "approved" as const,
        token,
        workspaceId: consumed.workspaceId,
        deviceType: consumed.deviceType,
        deviceName: consumed.deviceName,
      };
    }

    return { status: "expired" as const };
  });

  if (result.status === "not_found") {
    return NextResponse.json({ error: "SESSION_NOT_FOUND" }, { status: 404 });
  }
  if (result.status === "consumed") {
    return NextResponse.json({ status: "consumed", error: "ALREADY_USED" }, { status: 410 });
  }
  if (result.status === "expired") {
    return NextResponse.json({ status: "expired", error: "CODE_EXPIRED" }, { status: 410 });
  }

  return NextResponse.json(result);
}
