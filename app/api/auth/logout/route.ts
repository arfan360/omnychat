import { NextRequest, NextResponse } from "next/server";
import { destroySession } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  await destroySession();
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(`${origin}/login`);
}

export async function GET(req: NextRequest) {
  await destroySession();
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(`${origin}/login`);
}
