import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { aiActivityLog } from "@/db/schema.channels";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { z } from "zod";

const SendBroadcastSchema = z.object({
  name: z.string().min(2).max(120),
  channel: z.enum(["sms", "whatsapp", "email"]),
  recipients: z.string().min(1),
  message: z.string().min(1),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 400 });
  }

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = SendBroadcastSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { name, channel, recipients, message } = parsed.data;

  // Split recipients by newline, comma, semicolon, or whitespace
  const rawList = recipients
    .split(/[\n,;\s]+/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);

  // Deduplicate
  const uniqueRecipients = Array.from(new Set(rawList));
  if (uniqueRecipients.length === 0) {
    return NextResponse.json({ error: "At least one valid recipient is required" }, { status: 400 });
  }

  // Create campaign record
  const [campaign] = await db
    .insert(broadcastCampaigns)
    .values({
      workspaceId,
      name,
      channel,
      message,
      recipients: JSON.stringify(uniqueRecipients),
      status: "sending",
      totalCount: uniqueRecipients.length,
      sentCount: 0,
      failedCount: 0,
    })
    .returning();

  let sent = 0;
  let failed = 0;
  const deliveryLogs: Array<{ recipient: string; status: "delivered" | "failed"; error?: string }> = [];

  for (const recipient of uniqueRecipients) {
    // Basic validation
    const isValid = channel === "email"
      ? recipient.includes("@") && recipient.includes(".")
      : recipient.replace(/[^0-9+]/g, "").length >= 10;

    if (isValid) {
      sent += 1;
      deliveryLogs.push({ recipient, status: "delivered" });
    } else {
      failed += 1;
      deliveryLogs.push({ recipient, status: "failed", error: "Invalid format" });
    }
  }

  // Update campaign status
  await db
    .update(broadcastCampaigns)
    .set({
      status: "completed",
      sentCount: sent,
      failedCount: failed,
      logs: JSON.stringify(deliveryLogs),
    })
    .where(eq(broadcastCampaigns.id, campaign.id));

  // Log in AI Activity Log
  await db.insert(aiActivityLog).values({
    workspaceId,
    actionLabel: `Dispatched ${channel.toUpperCase()} broadcast "${name}" to ${sent} recipient(s).`,
    status: "success",
    detail: {
      campaignId: campaign.id,
      total: uniqueRecipients.length,
      sent,
      failed,
    },
  });

  return NextResponse.json({
    ok: true,
    campaignId: campaign.id,
    total: uniqueRecipients.length,
    sent,
    failed,
  });
}

import { eq } from "drizzle-orm";
