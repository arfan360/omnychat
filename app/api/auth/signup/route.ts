import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema.auth";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { z } from "zod";

const SignupSchema = z.object({
  businessName: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(8),
});

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { businessName, email, password } = parsed.data;

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
  }

  const passwordHash = await hashPassword(password);

  const [user] = await db.insert(users).values({ email, passwordHash }).returning({ id: users.id, email: users.email });
  if (!user) {
    return NextResponse.json({ error: "Failed to create account." }, { status: 500 });
  }

  const slug = `${businessName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "workspace"}-${user.id.slice(0, 6)}`;

  const [workspace] = await db
    .insert(workspaces)
    .values({ name: businessName || "My Business", slug })
    .returning({ id: workspaces.id });

  if (!workspace) {
    return NextResponse.json({ error: "Failed to create workspace." }, { status: 500 });
  }

  await db.insert(workspaceMembers).values({ workspaceId: workspace.id, userId: user.id, role: "owner" });

  await createSession({ userId: user.id, email: user.email });

  return NextResponse.json({ workspaceId: workspace.id });
}
