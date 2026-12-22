import { NextRequest, NextResponse } from "next/server";
import { handleYouTubeCallback } from "@/lib/social/oauth";
import { getSession } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  const reqUrl = new URL(request.url);
  const code = reqUrl.searchParams.get("code");
  const state = reqUrl.searchParams.get("state");
  const oauthError = reqUrl.searchParams.get("error");
  const dest = new URL("/command-agent?tab=video", request.url);
  dest.searchParams.set("platform", "youtube");

  if (oauthError) {
    dest.searchParams.set("oauth", "error");
    dest.searchParams.set("message", oauthError === "access_denied" ? "আপনি Google অনুমতি বাতিল করেছেন।" : oauthError);
    return NextResponse.redirect(dest);
  }

  if (!code || !state) {
    dest.searchParams.set("oauth", "error");
    dest.searchParams.set("message", "Google থেকে code বা state পাওয়া যায়নি।");
    return NextResponse.redirect(dest);
  }

  const session = await getSession();
  if (!session) {
    dest.searchParams.set("oauth", "error");
    dest.searchParams.set("message", "অনুগ্রহ করে প্রথমে লগইন করুন।");
    return NextResponse.redirect(dest);
  }

  try {
    const result = await handleYouTubeCallback({
      code,
      state,
      fallbackOrigin: reqUrl.origin,
    });
    if (!result.ok) {
      dest.searchParams.set("oauth", "error");
      dest.searchParams.set("message", result.error);
      return NextResponse.redirect(dest);
    }
    dest.searchParams.set("oauth", "success");
    dest.searchParams.set("message", `YouTube চ্যানেল "${result.channelName}" সফলভাবে কানেক্ট হয়েছে!`);
    return NextResponse.redirect(dest);
  } catch (err) {
    dest.searchParams.set("oauth", "error");
    dest.searchParams.set("message", err instanceof Error ? err.message : "YouTube কানেক্ট ব্যর্থ হয়েছে।");
    return NextResponse.redirect(dest);
  }
}
