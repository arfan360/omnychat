import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { verifyAddressWithGoogleMaps } from "@/lib/courier/workspace-integrations";
import { throttle } from "@/lib/rate-limit";

export const runtime = "nodejs";

const VerifySchema = z.object({
  address: z.string().min(3).max(400),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  const throttled = throttle(req, "orders:verify-address", 30, 60_000, wsId);
  if (throttled) return throttled;

  const body = await req.json().catch(() => ({}));
  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", message: "একটি বৈধ ঠিকানা লিখুন।" }, { status: 400 });
  }

  const result = await verifyAddressWithGoogleMaps(wsId, parsed.data.address);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
