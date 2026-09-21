import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export async function GET() {
  const apkPath = path.join(process.cwd(), "public", "downloads", "omnichat-gateway.apk");

  if (fs.existsSync(apkPath)) {
    const fileBuffer = fs.readFileSync(apkPath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="omnichat-gateway.apk"',
      },
    });
  }

  // If APK binary hasn't been built yet, redirect to instructions or return guidance JSON
  return NextResponse.json(
    {
      status: "source_ready",
      message:
        "The native Android companion source code is located at /android. Open it in Android Studio and click Build -> Build APK to generate the production APK.",
      localServerUrl: "http://10.47.110.41:3000",
      projectPath: "omnichat/android",
    },
    { status: 200 }
  );
}
