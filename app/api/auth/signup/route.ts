import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema.auth";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { fireAndForget, notifySuperAdmins } from "@/lib/notifications/notify";
import { z } from "zod";

const SignupSchema = z.object({
  businessName: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(8),
});

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { businessName, password } = parsed.data;
  const email = parsed.data.email.toLowerCase().trim();

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
  }

  const passwordHash = await hashPassword(password);

  const [user] = await db.insert(users).values({ email, passwordHash }).returning({ id: users.id, email: users.email });
  if (!user) {
    return NextResponse.json({ error: "Failed to create account." }, { status: 500 });
  }

  const isSuper = isSuperAdminEmail(email);
  const status = isSuper ? "active" : "pending";
  const cleanPrefix = businessName.toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "workspace";
  const slug = `${cleanPrefix}-${Math.random().toString(36).slice(2, 7)}`;

  const [workspace] = await db
    .insert(workspaces)
    .values({ name: businessName || "My Business", slug, status })
    .returning({ id: workspaces.id, status: workspaces.status });

  if (!workspace) {
    return NextResponse.json({ error: "Failed to create workspace." }, { status: 500 });
  }

  await db.insert(workspaceMembers).values({ workspaceId: workspace.id, userId: user.id, role: "owner" });

  await createSession({ userId: user.id, email: user.email });

  if (!isSuper) {
    fireAndForget(
      notifySuperAdmins({
        type: "workspace_signup",
        title: `🏪 নতুন দোকান অনুমোদনের অপেক্ষায়: ${businessName}`,
        body: `ইমেইল: ${user.email} — অনুমোদন দিতে ক্লিক করুন।`,
        linkUrl: `/admin?tab=accounts&replyWorkspace=${workspace.id}`,
        urgent: true,
      })
    );
  }

  return NextResponse.json({ workspaceId: workspace.id });
}
