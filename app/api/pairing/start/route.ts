import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { devicePairingSessions } from "@/db/schema.agent";
import { withSystemContext } from "@/lib/db/rls-context";

const StartPairingSchema = z.object({
  deviceType: z.enum(["desktop", "android"]).default("desktop"),
  deviceName: z.string().trim().min(1).max(80).default("Windows PC"),
  osPlatform: z.string().trim().max(32).optional(),
});

const PAIRING_TTL_MS = 5 * 60 * 1000; // Strictly 5 minutes

function generateSixDigitCode(): string {
  const n = crypto.randomInt(100000, 1000000);
  return String(n);
}

function formatCode(raw: string): string {
  return `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;
}

/**
 * POST /api/pairing/start
 * Initiates a 5-minute, single-use One-Click Auto-Pairing session (Zero-Token UX).
 * Stores ONLY the SHA-256 hash of `pollSecret` so guessing a 6-digit code alone
 * can never retrieve the issued token.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = StartPairingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const rawCode = generateSixDigitCode();
  const formattedCode = formatCode(rawCode);
  const pollSecret = `ocp_${crypto.randomBytes(24).toString("base64url")}`;
  const pollSecretHash = crypto.createHash("sha256").update(pollSecret).digest("hex");
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);

  await withSystemContext(async (tx) => {
    await tx.insert(devicePairingSessions).values({
      pairCode: rawCode,
      pollSecretHash,
      deviceType: parsed.data.deviceType,
      deviceName: parsed.data.deviceName,
      osPlatform: parsed.data.osPlatform ?? null,
      status: "pending",
      expiresAt,
    });
  });

  const verifyPath = `/assistant/pair?code=${formattedCode}`;

  return NextResponse.json(
    {
      ok: true,
      pairCode: formattedCode,
      rawCode,
      pollSecret,
      verifyUrl: verifyPath,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: 300,
    },
    { status: 201 }
  );
}
