/**
 * GET /api/sms/import/status?workspaceId=...&importSessionId=...
 *
 * Returns the current import session progress.
 * Polled by the UI during import to update the progress bar.
 *
 * Also handles PATCH to mark a session as completed or failed.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsImportSessions } from "@/db/schema.sms";
import { and, eq } from "drizzle-orm";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    const importSessionId = searchParams.get("importSessionId");

    if (!workspaceId || !importSessionId) {
      return NextResponse.json({ error: "workspaceId and importSessionId required" }, { status: 400 });
    }

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    const [row] = await db
      .select()
      .from(smsImportSessions)
      .where(
        and(
          eq(smsImportSessions.id, importSessionId),
          eq(smsImportSessions.workspaceId, workspaceId)
        )
      )
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "Import session not found" }, { status: 404 });
    }

    const progressPercent =
      row.totalFound > 0
        ? Math.round((row.totalProcessed / row.totalFound) * 100)
        : 0;

    return NextResponse.json({
      ...row,
      progressPercent,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId, importSessionId, status, errorMessage } = await req.json();

    if (!workspaceId || !importSessionId || !status) {
      return NextResponse.json({ error: "workspaceId, importSessionId, status required" }, { status: 400 });
    }

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    await db
      .update(smsImportSessions)
      .set({
        status,
        errorMessage: errorMessage ?? null,
        completedAt: ["completed", "failed"].includes(status) ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(smsImportSessions.id, importSessionId),
          eq(smsImportSessions.workspaceId, workspaceId)
        )
      );

    return NextResponse.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
