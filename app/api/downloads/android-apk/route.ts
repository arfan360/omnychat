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
  const edition =
    request.nextUrl.searchParams.get("edition")?.toLowerCase() === "lite" ? "lite" : "gateway";
  const fileName = edition === "lite" ? "omnichat-lite.apk" : "omnichat-gateway.apk";
  const downloadName = edition === "lite" ? "Omnichat-Lite-v2.2.0.apk" : "Omnichat-Gateway-v2.2.0.apk";
  const apkPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "downloads", fileName);

  try {
    const data = await fs.readFile(apkPath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": `attachment; filename="${downloadName}"`,
        "Content-Length": String(data.byteLength),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    if (edition === "lite") {
      const html = `<!doctype html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Omnichat Lite APK — প্রস্তুত হচ্ছে</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;padding:20px}
    .card{max-width:440px;width:100%;background:#18181b;border:1px solid #27272a;border-radius:20px;padding:24px;line-height:1.6}
    h1{font-size:18px;margin:0 0 8px}
    p{font-size:13px;color:#d4d4d8;margin:0 0 14px}
    .btn{display:block;text-align:center;text-decoration:none;font-weight:700;font-size:13px;padding:12px 16px;border-radius:12px;margin-top:10px}
    .primary{background:#059669;color:#fff}
    .secondary{background:#27272a;color:#f4f4f5;border:1px solid #3f3f46}
  </style>
</head>
<body>
  <div class="card">
    <h1>📦 Omnichat Lite APK এখনো বিল্ড হয়নি</h1>
    <p>সার্ভারে নতুন <strong>omnichat-lite.apk (v2.2.0)</strong> এখনো GitHub Actions থেকে বিল্ড হয়ে যুক্ত হয়নি।</p>
    <p>এখনই কোনো ওয়ার্নিং/ব্লক ছাড়া ফোনে অ্যাপ ও পুশ নোটিফিকেশন ব্যবহার করতে নিচের বাটন থেকে <strong>ব্রাউজার অ্যাপ (PWA)</strong> ইনস্টল করুন:</p>
    <a class="btn primary" href="/download">⚡ ব্রাউজার থেকে PWA ইনস্টল করুন (০ ব্লক)</a>
    <a class="btn secondary" href="/api/downloads/android-apk?edition=gateway">⬇ Gateway APK ডাউনলোড করুন</a>
  </div>
</body>
</html>`;
      return new NextResponse(html, {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return NextResponse.redirect(new URL(`/downloads/${fileName}`, request.url));
  }
}
