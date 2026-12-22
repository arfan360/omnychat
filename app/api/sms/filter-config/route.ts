/**
 * GET  /api/sms/filter-config?workspaceId=...
 * PUT  /api/sms/filter-config  → { workspaceId, trustedSenders, ignoredSenders, customKeywords, autoConfirmThreshold }
 *
 * Per-workspace SMS filter configuration.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsFilterConfig } from "@/db/schema.sms";
import { eq } from "drizzle-orm";
import { z } from "zod";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const workspaceId = new URL(req.url).searchParams.get("workspaceId");
    if (!workspaceId) return NextResponse.json({ error: "workspaceId required" }, { status: 400 });

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

    const [config] = await db
      .select()
      .from(smsFilterConfig)
      .where(eq(smsFilterConfig.workspaceId, workspaceId))
      .limit(1);

    return NextResponse.json(config ?? {
      trustedSenders: [],
      ignoredSenders: [],
      customKeywords: [],
      autoConfirmThreshold: "0.80",
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

const putSchema = z.object({
  workspaceId: z.string().uuid(),
  trustedSenders: z.array(z.string()).default([]),
  ignoredSenders: z.array(z.string()).default([]),
  customKeywords: z.array(z.string()).default([]),
  autoConfirmThreshold: z.number().min(0).max(1).default(0.8),
});

export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const raw = await req.json();
    const parsed = putSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    const { workspaceId, trustedSenders, ignoredSenders, customKeywords, autoConfirmThreshold } = parsed.data;
    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

    const existing = await db
      .select({ id: smsFilterConfig.id })
      .from(smsFilterConfig)
      .where(eq(smsFilterConfig.workspaceId, workspaceId))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(smsFilterConfig)
        .set({
          trustedSenders,
          ignoredSenders,
          customKeywords,
          autoConfirmThreshold: autoConfirmThreshold.toString(),
          updatedAt: new Date(),
        })
        .where(eq(smsFilterConfig.workspaceId, workspaceId));
    } else {
      await db.insert(smsFilterConfig).values({
        workspaceId,
        trustedSenders,
        ignoredSenders,
        customKeywords,
        autoConfirmThreshold: autoConfirmThreshold.toString(),
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
