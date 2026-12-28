import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema.auth";
import { eq } from "drizzle-orm";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, issueTokenPair } from "@/lib/auth/session";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { z } from "zod";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  clientType: z.enum(["web", "mobile", "desktop"]).optional(),
  deviceLabel: z.string().max(80).optional(),
});

export async function POST(request: NextRequest) {
  try {
    if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("placeholder")) {
      return NextResponse.json(
        { error: "Vercel-এ DATABASE_URL ভ্যারিয়েবল পাওয়া যায়নি। Environment Variables সেভ করে Redeploy দিন।" },
        { status: 500 }
      );
    }
    if (!process.env.SESSION_SECRET) {
      return NextResponse.json(
        { error: "Vercel-এ SESSION_SECRET ভ্যারিয়েবল পাওয়া যায়নি। Environment Variables সেভ করে Redeploy দিন।" },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => ({}));

    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    const { password, clientType, deviceLabel } = parsed.data;
    const email = parsed.data.email.toLowerCase().trim();

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    const isMatching = user?.passwordHash
      ? await verifyPassword(password, user.passwordHash)
      : false;

    if (!user || !isMatching) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    // Web/PWA always receives HttpOnly session cookie
    await createSession({ userId: user.id, email: user.email });
    const isSuper = isSuperAdminEmail(user.email);

    // Native mobile/desktop clients explicitly request short-lived Bearer + revocable Refresh tokens
    const headerClient = request.headers.get("x-client-type")?.toLowerCase();
    const wantsBearerTokens =
      clientType === "mobile" ||
      clientType === "desktop" ||
      headerClient === "mobile" ||
      headerClient === "desktop";

    if (wantsBearerTokens) {
      const tokens = await issueTokenPair(
        { userId: user.id, email: user.email },
        deviceLabel ?? (clientType || headerClient || "mobile")
      );
      return NextResponse.json({
        ok: true,
        redirectTo: isSuper ? "/admin" : "/dashboard",
        user: { id: user.id, email: user.email, isSuperAdmin: isSuper },
        ...tokens,
      });
    }

    return NextResponse.json({
      ok: true,
      redirectTo: isSuper ? "/admin" : "/dashboard",
    });
  } catch (err: unknown) {
    console.error("Login route error:", err);
    return NextResponse.json({ error: "An error occurred during sign in. Please try again." }, { status: 500 });
  }
}
