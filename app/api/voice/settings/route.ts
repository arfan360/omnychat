import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiCallingSettings } from "@/db/schema.voice";
import { eq } from "drizzle-orm";
import { getCallingSettings } from "@/lib/voice/scheduler";
import { z } from "zod";

const SettingsUpdateSchema = z.object({
  autoCallingEnabled: z.boolean().optional(),
  defaultCallingMode: z.enum(["computer", "android", "both"]).optional(),
  defaultDeviceId: z.string().uuid().nullable().optional(),
  fallbackPolicy: z.enum(["none", "fallback_to_android", "fallback_to_computer", "smart_balance"]).optional(),
  concurrencyLimit: z.number().int().min(1).max(10).optional(),
});

/**
 * Returns workspace AI Calling settings.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin", "agent"]);

  const settings = await getCallingSettings(membership.workspaceId);
  return NextResponse.json({ settings });
}

/**
 * Updates workspace AI Calling settings, including the master Automatic Calling toggle.
 * When switched OFF: scheduled automatic calls do NOT start, existing schedules remain saved.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = SettingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings data", details: parsed.error }, { status: 400 });
  }

  // Upsert settings
  await db
    .insert(aiCallingSettings)
    .values({
      workspaceId: membership.workspaceId,
      autoCallingEnabled: parsed.data.autoCallingEnabled ?? true,
      defaultCallingMode: parsed.data.defaultCallingMode ?? "computer",
      defaultDeviceId: parsed.data.defaultDeviceId ?? null,
      fallbackPolicy: parsed.data.fallbackPolicy ?? "none",
      concurrencyLimit: parsed.data.concurrencyLimit ?? 2,
    })
    .onConflictDoUpdate({
      target: aiCallingSettings.workspaceId,
      set: {
        ...(parsed.data.autoCallingEnabled !== undefined && { autoCallingEnabled: parsed.data.autoCallingEnabled }),
        ...(parsed.data.defaultCallingMode && { defaultCallingMode: parsed.data.defaultCallingMode }),
        ...(parsed.data.defaultDeviceId !== undefined && { defaultDeviceId: parsed.data.defaultDeviceId }),
        ...(parsed.data.fallbackPolicy && { fallbackPolicy: parsed.data.fallbackPolicy }),
        ...(parsed.data.concurrencyLimit && { concurrencyLimit: parsed.data.concurrencyLimit }),
        updatedAt: new Date(),
      },
    });

  const updated = await getCallingSettings(membership.workspaceId);
  return NextResponse.json({ settings: updated });
}
