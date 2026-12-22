/**
 * GET  /api/sms/parser-rules?workspaceId=...
 * POST /api/sms/parser-rules  → save a new learned rule
 * DELETE /api/sms/parser-rules?workspaceId=...&ruleId=...
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsParserRules } from "@/db/schema.sms";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const workspaceId = new URL(req.url).searchParams.get("workspaceId");
    if (!workspaceId) return NextResponse.json({ error: "workspaceId required" }, { status: 400 });

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    const rules = await db
      .select()
      .from(smsParserRules)
      .where(and(eq(smsParserRules.workspaceId, workspaceId), eq(smsParserRules.isActive, true)));

    return NextResponse.json(rules);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

const createSchema = z.object({
  workspaceId: z.string().uuid(),
  senderPattern: z.string().nullable().optional(),
  bodyPattern: z.string().min(1),
  transactionType: z.enum([
    "SALE", "PAYMENT", "RETURN", "CANCEL", "DUE", "DELIVERY",
    "ORDER", "EXPENSE", "OTHER", "PERSONAL", "UNKNOWN",
  ]),
  fieldMappings: z.record(z.string(), z.string()),
  exampleSmsBody: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const raw = await req.json();
    const parsed = createSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", details: parsed.error.flatten() }, { status: 400 });
    }

    const { workspaceId, ...rest } = parsed.data;
    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

    const [rule] = await db
      .insert(smsParserRules)
      .values({ workspaceId, ...rest })
      .returning({ id: smsParserRules.id });

    return NextResponse.json(rule, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get("workspaceId");
    const ruleId = searchParams.get("ruleId");

    if (!workspaceId || !ruleId) {
      return NextResponse.json({ error: "workspaceId and ruleId required" }, { status: 400 });
    }

    await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

    await db
      .update(smsParserRules)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(smsParserRules.id, ruleId), eq(smsParserRules.workspaceId, workspaceId)));

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
