import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations, contacts } from "@/db/schema.channels";
import { orders, customerNotes } from "@/db/schema.ecommerce";
import { and, eq, desc, or } from "drizzle-orm";
import { calculateDeliverySuccessRate } from "@/lib/courier/steadfast";

const NoteCreateSchema = z.object({
  contactId: z.string().uuid(),
  noteText: z.string().trim().min(1).max(2000),
});

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  const { searchParams } = new URL(req.url);
  const conversationId = searchParams.get("conversationId");
  if (!conversationId || !z.string().uuid().safeParse(conversationId).success) {
    return NextResponse.json({ error: "Invalid conversationId" }, { status: 400 });
  }

  const [conv] = await db
    .select({
      id: conversations.id,
      contactId: conversations.contactId,
      assignedAgentUserId: conversations.assignedAgentUserId,
      snoozeUntil: conversations.snoozeUntil,
    })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, wsId)))
    .limit(1);

  if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, conv.contactId), eq(contacts.workspaceId, wsId)))
    .limit(1);

  const phone = contact?.externalContactId || contact?.displayName || "";

  // Get orders linked to this contact OR matching customer phone number
  const customerOrders = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.workspaceId, wsId),
        phone.replace(/\D/g, "").length >= 8
          ? or(eq(orders.contactId, conv.contactId), eq(orders.customerPhone, phone))
          : eq(orders.contactId, conv.contactId)
      )
    )
    .orderBy(desc(orders.createdAt))
    .limit(10);

  // Delivery rate stats
  const stats = calculateDeliverySuccessRate(
    phone,
    customerOrders.map((o) => ({ status: o.status }))
  );

  // Notes (strictly workspace-scoped)
  const notes = await db
    .select()
    .from(customerNotes)
    .where(and(eq(customerNotes.contactId, conv.contactId), eq(customerNotes.workspaceId, wsId)))
    .orderBy(desc(customerNotes.createdAt))
    .limit(20);

  return NextResponse.json({
    contact,
    orders: customerOrders,
    stats,
    notes,
    assignedAgentUserId: conv.assignedAgentUserId,
    snoozeUntil: conv.snoozeUntil,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const rawBody = await req.json().catch(() => ({}));
  const parsed = NoteCreateSchema.safeParse(rawBody);
  if (!parsed.success) return NextResponse.json({ error: "Invalid contactId or noteText" }, { status: 400 });
  const { contactId, noteText } = parsed.data;

  // Verify contact belongs to this workspace (prevents cross-tenant note injection)
  const [validContact] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, context.activeWorkspace.id)))
    .limit(1);
  if (!validContact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

  const [newNote] = await db
    .insert(customerNotes)
    .values({
      workspaceId: context.activeWorkspace.id,
      contactId,
      authorUserId: session.userId,
      noteText,
    })
    .returning();

  return NextResponse.json({ success: true, note: newNote });
}
