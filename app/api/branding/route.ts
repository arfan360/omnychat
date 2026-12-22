import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceBranding } from "@/db/schema.growth";

const BrandingSchema = z.object({
  brandName: z.string().trim().min(1).max(80),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "সঠিক হেক্স কালার দিন (যেমন #0f172a)"),
  logoUrl: z.string().trim().max(500).optional().nullable(),
  welcomeMessage: z.string().trim().min(2).max(300),
  widgetPosition: z.enum(["bottom-right", "bottom-left"]).default("bottom-right"),
  showPoweredBy: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const publicWsId = new URL(req.url).searchParams.get("workspaceId");
  let workspaceId = "";

  if (publicWsId && z.string().uuid().safeParse(publicWsId).success) {
    workspaceId = publicWsId;
  } else {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const context = await getActiveWorkspaceContext(session.userId);
    if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
    workspaceId = context.activeWorkspace.id;
  }

  const [row] = await db
    .select()
    .from(workspaceBranding)
    .where(eq(workspaceBranding.workspaceId, workspaceId))
    .limit(1);

  return NextResponse.json({
    branding: row ?? {
      brandName: "Omnichat",
      primaryColor: "#0f172a",
      logoUrl: "",
      welcomeMessage: "আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?",
      widgetPosition: "bottom-right",
      showPoweredBy: true,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = BrandingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid branding data" }, { status: 400 });
  }

  const workspaceId = context.activeWorkspace.id;
  const [saved] = await db
    .insert(workspaceBranding)
    .values({
      workspaceId,
      brandName: parsed.data.brandName,
      primaryColor: parsed.data.primaryColor,
      logoUrl: parsed.data.logoUrl || null,
      welcomeMessage: parsed.data.welcomeMessage,
      widgetPosition: parsed.data.widgetPosition,
      showPoweredBy: parsed.data.showPoweredBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [workspaceBranding.workspaceId],
      set: {
        brandName: parsed.data.brandName,
        primaryColor: parsed.data.primaryColor,
        logoUrl: parsed.data.logoUrl || null,
        welcomeMessage: parsed.data.welcomeMessage,
        widgetPosition: parsed.data.widgetPosition,
        showPoweredBy: parsed.data.showPoweredBy,
        updatedAt: new Date(),
      },
    })
    .returning();

  return NextResponse.json({ success: true, branding: saved });
}
