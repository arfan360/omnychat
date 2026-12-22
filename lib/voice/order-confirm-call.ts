import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { aiCallSchedules } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";

/**
 * Queues an automated Bangla order-confirmation voice call into `ai_call_schedules`
 * so the Android Gateway / voice dispatcher can call the customer and confirm
 * address & COD order before shipping.
 */
export async function queueOrderConfirmationCall(params: {
  workspaceId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  totalAmount: number;
  deliveryAddress: string;
}): Promise<{ queued: boolean; scheduleId?: string; reason?: string }> {
  const cleanPhone = params.customerPhone.trim();
  if (cleanPhone.replace(/\D/g, "").length < 8) {
    return { queued: false, reason: "Invalid customer phone" };
  }

  const [agent] = await db
    .select({ id: aiAgents.id })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, params.workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  const purpose = `অর্ডার কনফার্মেশন কল #${params.orderNumber}: কাস্টমার ${params.customerName}-এর কাছ থেকে ঠিকানা (${params.deliveryAddress}) ও মোট ৳${params.totalAmount} টাকার অর্ডার বাংলায় নিশ্চিত করুন।`;

  const [created] = await db
    .insert(aiCallSchedules)
    .values({
      workspaceId: params.workspaceId,
      agentId: agent?.id ?? null,
      phoneNumber: cleanPhone,
      customerName: params.customerName,
      customInstructions: purpose,
      scheduledAt: new Date(Date.now() + 60_000), // 1 minute from now
      status: "scheduled",
      callSettings: {
        bargeIn: true,
        languageMode: "bn",
        orderNumber: params.orderNumber,
      },
    })
    .returning({ id: aiCallSchedules.id });

  return { queued: true, scheduleId: created?.id };
}
