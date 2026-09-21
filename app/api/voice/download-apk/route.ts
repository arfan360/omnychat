import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export async function GET(request: Request) {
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

  const acceptHeader = request.headers.get("accept") || "";
  const isHtml = acceptHeader.includes("text/html");

  if (isHtml) {
    const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Omnichat Android Calling Gateway</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; }
    body { background: #0a0a0c; color: #f3f4f6; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { background: #16161a; border: 1px solid #27272a; border-radius: 20px; max-width: 520px; width: 100%; padding: 28px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .badge { display: inline-flex; align-items: center; gap: 6px; background: #064e3b; color: #34d399; font-size: 12px; font-weight: 600; padding: 4px 12px; rounded-pill: 9999px; border-radius: 9999px; margin-bottom: 16px; }
    h1 { font-size: 22px; font-weight: 700; margin-bottom: 8px; color: #ffffff; }
    p { font-size: 14px; color: #9ca3af; line-height: 1.6; margin-bottom: 18px; }
    .box { background: #1f1f23; border: 1px solid #3f3f46; border-radius: 12px; padding: 16px; margin-bottom: 20px; }
    .box h2 { font-size: 14px; font-weight: 600; color: #e4e4e7; margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
    .box ol { padding-left: 20px; font-size: 13px; color: #a1a1aa; line-height: 1.6; }
    .box ol li { margin-bottom: 4px; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 13px 18px; border-radius: 12px; font-size: 14px; font-weight: 600; text-decoration: none; transition: all 0.2s; cursor: pointer; }
    .btn-primary { background: #10b981; color: #000000; margin-bottom: 10px; }
    .btn-primary:hover { background: #059669; }
    .btn-secondary { background: #27272a; color: #e4e4e7; border: 1px solid #3f3f46; }
    .btn-secondary:hover { background: #3f3f46; }
    .footer-note { font-size: 12px; color: #71717a; text-align: center; margin-top: 14px; }
    code { background: #27272a; color: #38bdf8; padding: 2px 6px; border-radius: 4px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">
      <span>●</span> <span>নেটিভ অ্যান্ড্রয়েড গেটওয়ে সোর্স রেডি</span>
    </div>
    <h1>Omnichat Android Calling Gateway 📱</h1>
    <p>
      Omnichat-এর পুরো অ্যান্ড্রয়েড সিম কলিং গেটওয়ে অ্যাপের সোর্স কোড প্রোজেক্টের <code>omnichat/android</code> ফোল্ডারে সংরক্ষিত আছে।
    </p>

    <div class="box">
      <h2>💡 কোনো অ্যাপ ইনস্টল ছাড়াই ব্রাউজারে কল টেস্ট করুন</h2>
      <p style="margin-bottom: 10px; font-size: 13px;">
        এআই কলিং পরীক্ষা করতে কোনো APK প্রয়োজন নেই! আপনার ফোনের ব্রাউজার থেকেই সরাসরি কথা বলতে পারেন:
      </p>
      <a href="/voice" class="btn btn-primary">
        <span>🎙️</span> <span>ব্রাউজারে লাইভ এআই কলিং চালু করুন</span>
      </a>
    </div>

    <div class="box">
      <h2>🛠️ অ্যান্ড্রয়েড APK বিল্ড করার নিয়ম:</h2>
      <ol>
        <li>আপনার পিসিতে <strong>Android Studio</strong> ওপেন করুন।</li>
        <li><code>Open Project</code> দিয়ে <code>omnichat/android</code> ফোল্ডারটি ওপেন করুন।</li>
        <li>মেনুবার থেকে <strong>Build ➔ Build Bundle(s) / APK(s) ➔ Build APK(s)</strong> চাপুন।</li>
        <li>তৈরি হওয়া APK ফাইলটি ফোনে ইনস্টল করলেই ফোনের সিম দিয়ে অটোমেটিক এআই কলিং চালু হয়ে যাবে!</li>
      </ol>
    </div>

    <a href="/dashboard" class="btn btn-secondary">
      <span>←</span> <span>ড্যাশবোর্ডে ফিরে যান</span>
    </a>

    <p class="footer-note">
      Omnichat Multi-Mode Calling System (WebRTC • Twilio • Cellular SIM)
    </p>
  </div>
</body>
</html>`;

    return new NextResponse(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // If client expects JSON:
  return NextResponse.json(
    {
      status: "source_ready",
      message:
        "The native Android companion source code is located at /android. Open it in Android Studio and click Build -> Build APK to generate the production APK.",
      projectPath: "omnichat/android",
    },
    { status: 200 }
  );
}

