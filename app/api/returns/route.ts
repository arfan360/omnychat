import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { returnRequests } from "@/db/schema.v4";
import { throttle } from "@/lib/rate-limit";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const PublicReturnSchema = z.object({
  orderNumber: z.string().trim().min(4).max(40),
  customerPhone: z.string().trim().min(8).max(24),
  workspaceId: z.string().uuid().optional(),
  requestType: z.enum(["return", "exchange", "refund"]).default("exchange"),
  reason: z.string().trim().min(4).max(1000),
  requestedSize: z.string().trim().max(40).optional(),
  photoUrls: z.array(z.string().url().max(1000)).max(5).optional().default([]),
});

const PatchReturnSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "approved", "rejected", "completed"]),
  adminNote: z.string().trim().max(500).optional(),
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
    .from(returnRequests)
    .where(eq(returnRequests.workspaceId, wsId))
    .orderBy(desc(returnRequests.createdAt))
    .limit(100);

  return NextResponse.json({ ok: true, returns: rows });
}

/** Public self-service return/exchange submission verified by orderNumber + customerPhone. */
export async function POST(req: NextRequest) {
  const throttled = throttle(req, "returns:public", 10, 60_000);
  if (throttled) return throttled;

  const parsed = PublicReturnSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক অর্ডার নম্বর, ফোন ও কারণ লিখুন।" }, { status: 400 });
  }
  const d = parsed.data;

  const [order] = await db
    .select({ id: orders.id, workspaceId: orders.workspaceId, customerPhone: orders.customerPhone })
    .from(orders)
    .where(
      d.workspaceId
        ? and(eq(orders.orderNumber, d.orderNumber.toUpperCase()), eq(orders.workspaceId, d.workspaceId))
        : eq(orders.orderNumber, d.orderNumber.toUpperCase())
    )
    .limit(1);

  if (!order) return NextResponse.json({ error: "অর্ডারটি পাওয়া যায়নি।" }, { status: 404 });
  const cleanDb = order.customerPhone.replace(/\D/g, "");
  const cleanIn = d.customerPhone.replace(/\D/g, "");
  if (cleanDb.slice(-8) !== cleanIn.slice(-8)) {
    return NextResponse.json({ error: "ফোন নম্বরটি এই অর্ডারের সাথে মিলছে না।" }, { status: 403 });
  }

  const [created] = await db
    .insert(returnRequests)
    .values({
      workspaceId: order.workspaceId,
      orderId: order.id,
      requestType: d.requestType,
      reason: d.reason,
      requestedSize: d.requestedSize || null,
      photoUrls: d.photoUrls,
      status: "pending",
    })
    .returning();

  const typeLabel =
    d.requestType === "refund"
      ? "রিফান্ড"
      : d.requestType === "return"
      ? "রিটার্ন"
      : "এক্সচেঞ্জ";
  fireAndForget(
    notifyWorkspace({
      workspaceId: order.workspaceId,
      type: d.requestType === "refund" ? "refund_request" : "return_request",
      title: `↩️ নতুন ${typeLabel} অনুরোধ (#${d.orderNumber.toUpperCase()})`,
      body: `${d.reason.slice(0, 180)} — ফোন: ${d.customerPhone}`,
      linkUrl: "/tickets",
      urgent: true,
    })
  );

  return NextResponse.json({ ok: true, returnRequest: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = PatchReturnSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const [updated] = await db
    .update(returnRequests)
    .set({ status: parsed.data.status, adminNote: parsed.data.adminNote || null, updatedAt: new Date() })
    .where(and(eq(returnRequests.id, parsed.data.id), eq(returnRequests.workspaceId, wsId)))
    .returning();

  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, returnRequest: updated });
}
