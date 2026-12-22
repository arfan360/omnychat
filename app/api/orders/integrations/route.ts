import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  deleteLogisticsIntegration,
  listLogisticsIntegrations,
  LOGISTICS_APP_TYPES,
  saveLogisticsIntegration,
} from "@/lib/courier/workspace-integrations";

export const runtime = "nodejs";

const SaveSchema = z.object({
  type: z.enum(LOGISTICS_APP_TYPES),
  displayName: z.string().min(1).max(120),
  credentials: z.record(z.string(), z.unknown()),
  verify: z.boolean().default(true),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  try {
    const items = await listLogisticsIntegrations(context.activeWorkspace.id);
    return NextResponse.json({ integrations: items });
  } catch (err) {
    return NextResponse.json(
      { error: "load_failed", message: err instanceof Error ? err.message : "লোড করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন কুরিয়ার ও Google API কী সেভ করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "সঠিক API তথ্য দিন।" },
      { status: 400 }
    );
  }

  try {
    const result = await saveLogisticsIntegration(context.activeWorkspace.id, parsed.data);
    return NextResponse.json({ ok: result.verified, ...result }, { status: result.verified ? 200 : 400 });
  } catch (err) {
    return NextResponse.json(
      { error: "save_failed", message: err instanceof Error ? err.message : "সেভ করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const ok = await deleteLogisticsIntegration(context.activeWorkspace.id, id);
  if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
