import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiVoiceContacts, aiCallingDevices } from "@/db/schema.voice";
import { eq, and, desc, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";

const ContactCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  phoneNumber: z.string().min(3, "Phone number is required").max(30),
  aliases: z.array(z.string()).optional().default([]),
  relationship: z.string().max(50).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  preferredCallingMode: z.enum(["computer", "android", "both"]).default("android"),
  preferredDeviceId: z.string().uuid().optional().nullable(),
});

const ContactUpdateSchema = ContactCreateSchema.partial().extend({
  id: z.string().uuid(),
});

/**
 * GET: Lists voice contacts for the workspace. Supports query ?q= search.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();

  let query = db
    .select({
      id: aiVoiceContacts.id,
      name: aiVoiceContacts.name,
      phoneNumber: aiVoiceContacts.phoneNumber,
      aliases: aiVoiceContacts.aliases,
      relationship: aiVoiceContacts.relationship,
      notes: aiVoiceContacts.notes,
      preferredCallingMode: aiVoiceContacts.preferredCallingMode,
      preferredDeviceId: aiVoiceContacts.preferredDeviceId,
      deviceName: aiCallingDevices.deviceName,
      callCount: aiVoiceContacts.callCount,
      lastCalledAt: aiVoiceContacts.lastCalledAt,
      createdAt: aiVoiceContacts.createdAt,
      updatedAt: aiVoiceContacts.updatedAt,
    })
    .from(aiVoiceContacts)
    .leftJoin(aiCallingDevices, eq(aiVoiceContacts.preferredDeviceId, aiCallingDevices.id))
    .where(eq(aiVoiceContacts.workspaceId, workspaceId))
    .$dynamic();

  if (q) {
    query = query.where(
      and(
        eq(aiVoiceContacts.workspaceId, workspaceId),
        or(
          ilike(aiVoiceContacts.name, `%${q}%`),
          ilike(aiVoiceContacts.phoneNumber, `%${q}%`),
          ilike(aiVoiceContacts.relationship, `%${q}%`),
          sql`array_to_string(${aiVoiceContacts.aliases}, ' ') ILIKE ${'%' + q + '%'}`
        )
      )
    );
  }

  const contacts = await query.orderBy(desc(aiVoiceContacts.lastCalledAt), desc(aiVoiceContacts.createdAt));

  return NextResponse.json({ contacts });
}

/**
 * POST: Create a new voice contact.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = ContactCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contact data", details: parsed.error }, { status: 400 });
  }

  // Normalize aliases: trim, lower-case duplicates, remove empty strings
  const rawAliases = parsed.data.aliases || [];
  const cleanedAliases = Array.from(
    new Set(
      rawAliases
        .map((a) => a.trim())
        .filter((a) => a.length > 0)
    )
  );

  const [contact] = await db
    .insert(aiVoiceContacts)
    .values({
      workspaceId,
      name: parsed.data.name.trim(),
      phoneNumber: parsed.data.phoneNumber.trim(),
      aliases: cleanedAliases,
      relationship: parsed.data.relationship?.trim() || null,
      notes: parsed.data.notes?.trim() || null,
      preferredCallingMode: parsed.data.preferredCallingMode,
      preferredDeviceId: parsed.data.preferredDeviceId || null,
    })
    .returning();

  return NextResponse.json({ contact }, { status: 201 });
}

/**
 * PATCH: Update an existing contact.
 */
export async function PATCH(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = ContactUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid contact update data", details: parsed.error }, { status: 400 });
  }

  const { id, ...dataToUpdate } = parsed.data;

  const updatePayload: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (dataToUpdate.name !== undefined) updatePayload.name = dataToUpdate.name.trim();
  if (dataToUpdate.phoneNumber !== undefined) updatePayload.phoneNumber = dataToUpdate.phoneNumber.trim();
  if (dataToUpdate.aliases !== undefined) {
    updatePayload.aliases = Array.from(
      new Set(
        dataToUpdate.aliases
          .map((a) => a.trim())
          .filter((a) => a.length > 0)
      )
    );
  }
  if (dataToUpdate.relationship !== undefined) updatePayload.relationship = dataToUpdate.relationship?.trim() || null;
  if (dataToUpdate.notes !== undefined) updatePayload.notes = dataToUpdate.notes?.trim() || null;
  if (dataToUpdate.preferredCallingMode !== undefined) updatePayload.preferredCallingMode = dataToUpdate.preferredCallingMode;
  if (dataToUpdate.preferredDeviceId !== undefined) updatePayload.preferredDeviceId = dataToUpdate.preferredDeviceId || null;

  const [updated] = await db
    .update(aiVoiceContacts)
    .set(updatePayload)
    .where(and(eq(aiVoiceContacts.id, id), eq(aiVoiceContacts.workspaceId, workspaceId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  return NextResponse.json({ contact: updated });
}

/**
 * DELETE: Delete a voice contact.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const { searchParams } = new URL(request.url);
  const idFromQuery = searchParams.get("id");
  const body = await request.json().catch(() => ({}));
  const id = idFromQuery || body.id;

  if (!id) {
    return NextResponse.json({ error: "Missing contact ID" }, { status: 400 });
  }

  const [deleted] = await db
    .delete(aiVoiceContacts)
    .where(and(eq(aiVoiceContacts.id, id), eq(aiVoiceContacts.workspaceId, workspaceId)))
    .returning({ id: aiVoiceContacts.id });

  if (!deleted) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, deletedId: deleted.id });
}
