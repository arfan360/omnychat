import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { getActiveWorkspaceContext, getUserWorkspaces } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { cookies } from "next/headers";
import { z } from "zod";

const CreateWorkspaceSchema = z.object({
  name: z.string().min(2).max(100),
  businessType: z.enum(["ecommerce", "madrasah", "education", "general"]).default("general"),
});

const SwitchWorkspaceSchema = z.object({
  workspaceId: z.string().uuid(),
});

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  return NextResponse.json({
    activeWorkspace: context?.activeWorkspace ?? null,
    workspaces: context?.allWorkspaces ?? [],
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = CreateWorkspaceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { name, businessType } = parsed.data;
  const rawClean = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  const cleanPrefix = rawClean || "workspace";
  const slug = `${cleanPrefix}-${Math.random().toString(36).slice(2, 7)}`;
  const initialStatus = isSuperAdminEmail(session.email) ? "active" : "pending";

  const [newWorkspace] = await db
    .insert(workspaces)
    .values({ name, slug, businessType, status: initialStatus })
    .returning();

  if (!newWorkspace) {
    return NextResponse.json({ error: "Failed to create workspace" }, { status: 500 });
  }

  // Add user as owner
  await db.insert(workspaceMembers).values({
    workspaceId: newWorkspace.id,
    userId: session.userId,
    role: "owner",
  });

  // Create initial AI agent for this workspace
  const defaultGreeting =
    businessType === "madrasah"
      ? `আসসালামু আলাইকুম, ${name}-এ আপনাকে স্বাগতম। আমি কীভাবে সাহায্য করতে পারি?`
      : `হ্যালো! ${name}-এ আপনাকে স্বাগতম। আপনার কী তথ্য বা সহায়তা প্রয়োজন?`;

  await db.insert(aiAgents).values({
    workspaceId: newWorkspace.id,
    name: `${name} AI Assistant`,
    greeting: defaultGreeting,
    personality: "friendly",
    languageMode: "auto",
  });

  // Switch to this new workspace in cookies
  const cookieStore = await cookies();
  cookieStore.set("omnichat_active_workspace", newWorkspace.id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });

  return NextResponse.json({ ok: true, workspace: newWorkspace });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SwitchWorkspaceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const all = await getUserWorkspaces(session.userId);
  const target = all.find((w) => w.id === parsed.data.workspaceId);
  if (!target) {
    return NextResponse.json({ error: "Not a member of this workspace" }, { status: 403 });
  }

  const cookieStore = await cookies();
  cookieStore.set("omnichat_active_workspace", target.id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  });

  return NextResponse.json({ ok: true, switchedTo: target });
}
