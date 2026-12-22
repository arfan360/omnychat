import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { getMetaAuthDialogUrl } from "@/lib/meta/oauth";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const context = await getActiveWorkspaceContext(session.userId);

  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.redirect(
      new URL("/channels?oauth=error&message=Unauthorized+role", request.url)
    );
  }

  const wantVideo = request.nextUrl.searchParams.get("video") === "1";
  const { url: metaDialogUrl, error } = getMetaAuthDialogUrl(context.activeWorkspace.id, session.userId, {
    includeVideoScopes: wantVideo,
  });

  if (error || !metaDialogUrl) {
    const errorMsg = encodeURIComponent(
      error || "Meta App credentials (META_APP_ID / FACEBOOK_APP_ID) not configured."
    );
    return NextResponse.redirect(new URL(`/channels?oauth=config_needed&message=${errorMsg}`, request.url));
  }

  return NextResponse.redirect(metaDialogUrl);
}
