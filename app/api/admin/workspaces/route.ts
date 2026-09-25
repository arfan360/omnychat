import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { aiCalls } from "@/db/schema.voice";
import { conversations, messages } from "@/db/schema.channels";
import { eq, desc, and } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { z } from "zod";

const CreateStoreSchema = z.object({
  businessName: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(6),
  plan: z.enum(["free", "pro", "enterprise"]).default("free"),
});

const UpdateStatusSchema = z.object({
  workspaceId: z.string().uuid(),
  action: z.enum(["approve", "suspend", "activate"]),
});

/**
 * Super Admin Management API.
 * Strict oversight across all client stores in the system.
 */
export async function GET(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  // Fetch all workspaces with their owners and metrics
  const allStores = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      status: workspaces.status,
      plan: workspaces.plan,
      businessType: workspaces.businessType,
      createdAt: workspaces.createdAt,
      ownerEmail: users.email,
    })
    .from(workspaces)
    .leftJoin(workspaceMembers, and(eq(workspaces.id, workspaceMembers.workspaceId), eq(workspaceMembers.role, "owner")))
    .leftJoin(users, eq(workspaceMembers.userId, users.id))
    .orderBy(desc(workspaces.createdAt));

  return NextResponse.json({ stores: allStores });
}

export async function POST(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = CreateStoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { businessName, email, password, plan } = parsed.data;

  // 1. Check if user already exists
  let [user] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);

  if (!user) {
    const passwordHash = await hashPassword(password);
    const [newUser] = await db
      .insert(users)
      .values({ email, passwordHash })
      .returning({ id: users.id, email: users.email });
    user = newUser;
  }

  if (!user) {
    return NextResponse.json({ error: "Failed to create or resolve user" }, { status: 500 });
  }

  // 2. Create Workspace pre-approved as 'active' by Super Admin
  const slug = `${businessName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "workspace"}-${user.id.slice(0, 6)}`;

  const [workspace] = await db
    .insert(workspaces)
    .values({
      name: businessName,
      slug,
      status: "active",
      plan,
    })
    .returning({ id: workspaces.id, name: workspaces.name, status: workspaces.status });

  if (!workspace) {
    return NextResponse.json({ error: "Failed to create workspace" }, { status: 500 });
  }

  // 3. Assign user as owner
  await db.insert(workspaceMembers).values({
    workspaceId: workspace.id,
    userId: user.id,
    role: "owner",
  });

  return NextResponse.json({
    success: true,
    store: {
      id: workspace.id,
      name: workspace.name,
      email: user.email,
      status: workspace.status,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const { workspaceId, action } = parsed.data;
  const newStatus = action === "suspend" ? "suspended" : "active";

  await db
    .update(workspaces)
    .set({
      status: newStatus,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, workspaceId));

  return NextResponse.json({ success: true, status: newStatus });
}

export async function DELETE(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get("workspaceId");

  if (!workspaceId) {
    return NextResponse.json({ error: "Missing workspaceId" }, { status: 400 });
  }

  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));

  return NextResponse.json({ success: true });
}
