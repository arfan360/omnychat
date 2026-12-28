import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/downloads/android-apk
 * Direct 1-click Android APK (v2.0.0 Hybrid App) download served straight from our
 * own site (`public/downloads/omnichat-gateway.apk`) — zero GitHub navigation needed!
 */
export async function GET(request: NextRequest) {
  const apkPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "downloads", "omnichat-gateway.apk");
  try {
    const data = await fs.readFile(apkPath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="Omnichat-v2.0.0.apk"',
        "Content-Length": String(data.byteLength),
        "Cache-Control": "no-cache",
      },
    });
  } catch {
    return NextResponse.redirect(new URL("/downloads/omnichat-gateway.apk", request.url));
  }
}
