import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { serviceBookings } from "@/db/schema.v4";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const CreateBookingSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(8).max(24),
  serviceName: z.string().trim().min(2).max(160),
  bookingAt: z.string().min(8).max(64),
  advanceAmountBdt: z.coerce.number().min(0).max(1000000).optional().default(0),
  trxId: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
});

const PatchBookingSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "confirmed", "completed", "cancelled"]),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(serviceBookings)
    .where(eq(serviceBookings.workspaceId, wsId))
    .orderBy(desc(serviceBookings.bookingAt))
    .limit(100);

  return NextResponse.json({ ok: true, bookings: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = CreateBookingSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক বুকিং তথ্য দিন।" }, { status: 400 });

  const dt = new Date(parsed.data.bookingAt);
  if (Number.isNaN(dt.getTime())) return NextResponse.json({ error: "অবৈধ তারিখ ও সময়।" }, { status: 400 });

  const [booking] = await db
    .insert(serviceBookings)
    .values({
      workspaceId: wsId,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      serviceName: parsed.data.serviceName,
      bookingAt: dt,
      advanceAmountBdt: parsed.data.advanceAmountBdt.toFixed(2),
      trxId: parsed.data.trxId || null,
      notes: parsed.data.notes || null,
      status: "confirmed",
    })
    .returning();

  fireAndForget(
    notifyWorkspace({
      workspaceId: wsId,
      type: "booking",
      title: `📅 নতুন বুকিং: ${parsed.data.serviceName}`,
      body: `${parsed.data.customerName} (${parsed.data.customerPhone}) — ${dt.toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}`,
      linkUrl: "/bookings",
      urgent: true,
    })
  );

  return NextResponse.json({ ok: true, booking }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = PatchBookingSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const [updated] = await db
    .update(serviceBookings)
    .set({ status: parsed.data.status })
    .where(and(eq(serviceBookings.id, parsed.data.id), eq(serviceBookings.workspaceId, wsId)))
    .returning();

  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, booking: updated });
}
