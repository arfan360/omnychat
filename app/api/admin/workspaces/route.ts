import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { aiCalls } from "@/db/schema.voice";
import { channels, conversations, messages } from "@/db/schema.channels";
import { count, eq, desc, and } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { z } from "zod";
import { withSystemContext } from "@/lib/db/rls-context";
import {
  grantDefaultWorkspacePermissions,
  logSuperAdminAudit,
} from "@/lib/auth/platform-permissions";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const CreateStoreSchema = z.object({
  businessName: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(6),
  plan: z.enum(["free", "pro", "enterprise"]).default("free"),
});

const UpdateStatusSchema = z.object({
  workspaceId: z.string().uuid(),
  action: z.enum(["approve", "suspend", "activate", "update_plan"]),
  plan: z.enum(["free", "pro", "enterprise"]).optional(),
  adminNote: z.string().trim().max(500).optional(),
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
  const allStores = await withSystemContext(async (tx) => {
    const stores = await tx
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
      .leftJoin(workspaceMembers, and(eq(workspaces.id, workspaceMembers.workspaceId, ), eq(workspaceMembers.role, "owner")))
      .leftJoin(users, eq(workspaceMembers.userId, users.id))
      .orderBy(desc(workspaces.createdAt));

    const [memberCounts, channelCounts, conversationCounts, messageCounts, callCounts] = await Promise.all([
      tx.select({ workspaceId: workspaceMembers.workspaceId, value: count() }).from(workspaceMembers).groupBy(workspaceMembers.workspaceId),
      tx.select({ workspaceId: channels.workspaceId, value: count() }).from(channels).groupBy(channels.workspaceId),
      tx.select({ workspaceId: conversations.workspaceId, value: count() }).from(conversations).groupBy(conversations.workspaceId),
      tx.select({ workspaceId: messages.workspaceId, value: count() }).from(messages).groupBy(messages.workspaceId),
      tx.select({ workspaceId: aiCalls.workspaceId, value: count() }).from(aiCalls).groupBy(aiCalls.workspaceId),
    ]);

    const memberMap = new Map(memberCounts.map((m) => [m.workspaceId, m.value]));
    const channelMap = new Map(channelCounts.map((c) => [c.workspaceId, c.value]));
    const conversationMap = new Map(conversationCounts.map((c) => [c.workspaceId, c.value]));
    const messageMap = new Map(messageCounts.map((m) => [m.workspaceId, m.value]));
    const callMap = new Map(callCounts.map((c) => [c.workspaceId, c.value]));

    return stores.map((store) => ({
      ...store,
      metrics: {
        members: memberMap.get(store.id) ?? 0,
        channels: channelMap.get(store.id) ?? 0,
        conversations: conversationMap.get(store.id) ?? 0,
        messages: messageMap.get(store.id) ?? 0,
        calls: callMap.get(store.id) ?? 0,
      },
    }));
  });

  return NextResponse.json({ stores: allStores });
}

export async function POST(req: NextRequest) {
  const host = req.headers.get("host");
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(host);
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

  const result = await withSystemContext(async (tx) => {
    // 1. Check if user already exists
    let [user] = await tx.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);

    if (!user) {
      const passwordHash = await hashPassword(password);
      const [newUser] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .returning({ id: users.id, email: users.email });
      user = newUser;
    }

    if (!user) throw new Error("Failed to create or resolve user");

  // 2. Create Workspace pre-approved as 'active' by Super Admin
  const slug = `${businessName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "workspace"}-${user.id.slice(0, 6)}`;

    const [workspace] = await tx
    .insert(workspaces)
    .values({
      name: businessName,
      slug,
      status: "active",
      plan,
    })
    .returning({ id: workspaces.id, name: workspaces.name, status: workspaces.status });

    if (!workspace) throw new Error("Failed to create workspace");

  // 3. Assign user as owner
    await tx.insert(workspaceMembers).values({
    workspaceId: workspace.id,
    userId: user.id,
    role: "owner",
  });

    return {
    success: true,
    store: {
      id: workspace.id,
      name: workspace.name,
      email: user.email,
      status: workspace.status,
    },
    };
  });

  await grantDefaultWorkspacePermissions(result.store.id, admin.email);
  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "workspace.created",
    targetWorkspaceId: result.store.id,
    targetWorkspaceName: result.store.name,
    summary: `নতুন দোকান "${result.store.name}" (${result.store.email}) প্ল্যান: ${plan} তৈরি ও সক্রিয় করা হয়েছে`,
    meta: { plan, ownerEmail: result.store.email },
  });

  return NextResponse.json(result);
}

export async function PATCH(req: NextRequest) {
  const host = req.headers.get("host");
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const { workspaceId, action, plan, adminNote } = parsed.data;

  const existing = await withSystemContext(async (tx) => {
    const [ws] = await tx
      .select({ id: workspaces.id, name: workspaces.name, status: workspaces.status, plan: workspaces.plan })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    return ws ?? null;
  });

  if (!existing) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  if (action === "update_plan") {
    if (!plan) {
      return NextResponse.json({ error: "Plan is required" }, { status: 400 });
    }
    await withSystemContext((tx) =>
      tx.update(workspaces).set({ plan, updatedAt: new Date() }).where(eq(workspaces.id, workspaceId))
    );
    await logSuperAdminAudit({
      actorEmail: admin.email,
      action: "workspace.plan_changed",
      targetWorkspaceId: workspaceId,
      targetWorkspaceName: existing.name,
      summary: `"${existing.name}" দোকানের প্ল্যান ${existing.plan} → ${plan} পরিবর্তন করা হয়েছে`,
      meta: { oldPlan: existing.plan, newPlan: plan },
    });
    return NextResponse.json({ success: true, plan });
  }

  const newStatus = action === "suspend" ? "suspended" : "active";

  await withSystemContext((tx) => tx
    .update(workspaces)
    .set({ status: newStatus, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId)));

  if (action === "approve") {
    await grantDefaultWorkspacePermissions(workspaceId, admin.email);
  }

  // Send automatic in-app message + real Web Push notification to the merchant
  const noteSuffix = adminNote?.trim() ? `\n\nঅ্যাডমিন বার্তা: ${adminNote.trim()}` : "";
  if (action === "approve") {
    fireAndForget(
      notifyWorkspace({
        workspaceId,
        type: "workspace_approved",
        title: "🎉 অভিনন্দন! আপনার দোকান অনুমোদিত হয়েছে",
        body: `স্বাগতম! আপনার "${existing.name}" অ্যাকাউন্টটি সফলভাবে সক্রিয় করা হয়েছে। এখন আপনি ড্যাশবোর্ডের সকল ফিচার ব্যবহার করতে পারবেন।${noteSuffix}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );
  } else if (action === "activate") {
    fireAndForget(
      notifyWorkspace({
        workspaceId,
        type: "workspace_approved",
        title: "✅ আপনার দোকান পুনরায় সক্রিয় হয়েছে",
        body: `আপনার "${existing.name}" অ্যাকাউন্টটি আবার চালু করা হয়েছে।${noteSuffix}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );
  } else if (action === "suspend") {
    fireAndForget(
      notifyWorkspace({
        workspaceId,
        type: "workspace_suspended",
        title: "🚫 আপনার অ্যাকাউন্ট সাময়িকভাবে স্থগিত করা হয়েছে",
        body: `বিস্তারিত জানতে অ্যাডমিনের সাথে বার্তায় যোগাযোগ করুন।${noteSuffix}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );
  }

  const actionLabel =
    action === "approve" ? "অনুমোদন" : action === "suspend" ? "স্থগিত" : "পুনরায় সক্রিয়";

  const actionCode =
    action === "approve"
      ? "workspace.approved"
      : action === "suspend"
      ? "workspace.suspended"
      : "workspace.activated";

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: actionCode,
    targetWorkspaceId: workspaceId,
    targetWorkspaceName: existing.name,
    summary: `"${existing.name}" দোকানটি ${actionLabel} করা হয়েছে`,
    meta: { oldStatus: existing.status, newStatus },
  });

  return NextResponse.json({ success: true, status: newStatus });
}

export async function DELETE(req: NextRequest) {
  const host = req.headers.get("host");
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get("workspaceId");

  if (!workspaceId || !z.string().uuid().safeParse(workspaceId).success) {
    return NextResponse.json({ error: "Invalid or missing workspaceId" }, { status: 400 });
  }

  const deleted = await withSystemContext(async (tx) => {
    const [ws] = await tx
      .delete(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .returning({ id: workspaces.id, name: workspaces.name });
    return ws ?? null;
  });

  if (!deleted) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "workspace.deleted",
    targetWorkspaceId: deleted.id,
    targetWorkspaceName: deleted.name,
    summary: `"${deleted.name}" দোকানটি স্থায়ীভাবে মুছে ফেলা হয়েছে`,
  });

  return NextResponse.json({ success: true });
}
