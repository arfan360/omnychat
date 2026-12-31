import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/downloads/android-apk?edition=lite|gateway
 * - `lite` (recommended): Play-Protect-friendly APK without READ_SMS, RECEIVE_SMS,
 *   READ_CALL_LOG, or Telecom permissions.
 * - `gateway`: Full SIM calling gateway & SMS accounting APK for a dedicated device.
 */
export async function GET(request: NextRequest) {
  const edition = request.nextUrl.searchParams.get("edition")?.toLowerCase() === "lite" ? "lite" : "gateway";
  const fileName = edition === "lite" ? "omnichat-lite.apk" : "omnichat-gateway.apk";
  const downloadName = edition === "lite" ? "Omnichat-Lite-v2.1.0.apk" : "Omnichat-Gateway-v2.1.0.apk";
  const apkPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "downloads", fileName);

  try {
    const data = await fs.readFile(apkPath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": `attachment; filename="${downloadName}"`,
        "Content-Length": String(data.byteLength),
        "Cache-Control": "no-cache",
      },
    });
  } catch {
    if (edition === "lite") {
      return NextResponse.json(
        {
          error: "LITE_APK_BUILDING",
          message:
            "Omnichat Lite APK is currently being built by GitHub Actions. Please try again in ~3 minutes or install the PWA right now from your browser.",
        },
        { status: 503 }
      );
    }
    return NextResponse.redirect(new URL(`/downloads/${fileName}`, request.url));
  }
}
