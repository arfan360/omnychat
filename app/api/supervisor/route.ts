import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { runSupervisorAgent, SPECIALIST_ROSTER, type SpecialistRole } from "@/lib/ai/supervisor";
import { throttle } from "@/lib/rate-limit";

const RunSchema = z.object({
  prompt: z.string().trim().min(2).max(2000),
  role: z
    .enum(["auto", "sales", "video_director", "coding_architect", "accounts_report", "ad_manager", "trend_watch"])
    .optional()
    .default("auto"),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const keys = await getWorkspaceProviderKeys(wsId);
  return NextResponse.json({
    ok: true,
    activeKeysCount: keys.length,
    primaryProvider: keys[0]?.provider || null,
    singleKeyShared: keys.length > 0,
    specialists: Object.values(SPECIALIST_ROSTER).map((s) => ({
      role: s.role,
      titleBn: s.titleBn,
      titleEn: s.titleEn,
      icon: s.icon,
      complexity: s.complexity,
      descriptionBn: s.descriptionBn,
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const throttled = throttle(req, "supervisor:run", 30, 60_000, wsId);
  if (throttled) return throttled;

  const parsed = RunSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক নির্দেশনা লিখুন।" }, { status: 400 });

  try {
    const out = await runSupervisorAgent({
      workspaceId: wsId,
      prompt: parsed.data.prompt,
      explicitRole: parsed.data.role === "auto" ? undefined : (parsed.data.role as SpecialistRole),
    });
    return NextResponse.json(out);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Supervisor agent error" },
      { status: 500 }
    );
  }
}
