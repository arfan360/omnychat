import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export async function GET() {
  const apkPath = path.join(process.cwd(), "public", "downloads", "omnichat-gateway.apk");

  // 1. If local APK file is built and placed in public/downloads, stream directly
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

  // 2. Return a clean, responsive mobile-friendly installer page (No 404!)
  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Omnichat — Mobile App & Gateway</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; }
    body { background: #0a0a0c; color: #f3f4f6; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { background: #16161a; border: 1px solid #27272a; border-radius: 20px; max-width: 480px; width: 100%; padding: 24px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .badge { display: inline-flex; align-items: center; gap: 6px; background: #064e3b; color: #34d399; font-size: 12px; font-weight: 600; padding: 4px 12px; border-radius: 9999px; margin-bottom: 14px; }
    h1 { font-size: 20px; font-weight: 700; margin-bottom: 8px; color: #ffffff; }
    p { font-size: 13px; color: #9ca3af; line-height: 1.6; margin-bottom: 16px; }
    .box { background: #1f1f23; border: 1px solid #3f3f46; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    .box h2 { font-size: 14px; font-weight: 600; color: #e4e4e7; margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 13px 18px; border-radius: 12px; font-size: 14px; font-weight: 600; text-decoration: none; transition: all 0.2s; cursor: pointer; border: none; }
    .btn-primary { background: #10b981; color: #000000; margin-bottom: 10px; }
    .btn-primary:hover { background: #059669; }
    .btn-secondary { background: #27272a; color: #e4e4e7; border: 1px solid #3f3f46; margin-bottom: 10px; }
    .btn-secondary:hover { background: #3f3f46; }
    .guide-steps { font-size: 12px; color: #a1a1aa; line-height: 1.6; padding-left: 18px; }
    .guide-steps li { margin-bottom: 6px; }
    .alert-note { background: #451a03; border: 1px solid #78350f; color: #fde68a; padding: 12px; border-radius: 10px; font-size: 12px; margin-bottom: 16px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">
      <span>●</span> <span>মোবাইল অ্যাক্সেস ও কলিং</span>
    </div>
    <h1>Omnichat Mobile App & Gateway 📱</h1>
    <p>
      আপনার ফোনে Omnichat চালানো এবং এআই কলিং পরীক্ষা করার সব বিকল্প নিচে রয়েছে:
    </p>

    <div class="box" style="border-color: #059669; background: #064e3b15;">
      <h2>📱 ১. সিম কলিং গেটওয়ে APK ডাউনলোড</h2>
      <p style="font-size: 12px; margin-bottom: 10px; color: #a7f3d0;">
        ফোনের সিম কার্ড দিয়ে স্বয়ংক্রিয় এআই কল করতে কম্প্যানিয়ন অ্যাপটি ডাউনলোড করুন:
      </p>
      <a href="https://github.com/jahanbushra978/chat-of-father/releases/download/latest-apk/omnichat-gateway.apk" class="btn btn-primary" style="background: #10b981; color: #000000;">
        <span>📥</span> <span>সরাসরি APK ফাইল ডাউনলোড করুন</span>
      </a>
      <p style="font-size: 11px; color: #9ca3af; margin-top: 6px; margin-bottom: 0;">
        (ডাউনলোড সম্পন্ন হলে নোটিফিকেশন বারে চাপ দিয়ে Install করুন)
      </p>
    </div>

    <div class="box">
      <h2>🚀 ২. ফোনে ১-ক্লিকে অ্যাপ ইনস্টল (PWA)</h2>
      <p style="font-size: 12px; margin-bottom: 10px;">
        Chrome ব্রাউজারের মাধ্যমে সরাসরি আপনার ফোনের হোম স্ক্রিনে ইনস্টল করে নিন:
      </p>
      <ol class="guide-steps" style="margin-bottom: 12px;">
        <li>আপনার ব্রাউজারের উপরে ডানদিকের <strong>৩টি ডট (⋮)</strong> মেনুতে চাপুন।</li>
        <li><strong>"Install app"</strong> বা <strong>"Add to Home screen"</strong> সিলেক্ট করুন।</li>
      </ol>
      <a href="/dashboard" class="btn btn-secondary">
        <span>🏠</span> <span>ড্যাশবোর্ডে গিয়ে অ্যাপ ইনস্টল করুন</span>
      </a>
    </div>

    <div class="box">
      <h2>🎙️ ৩. কোনো অ্যাপ ছাড়া ব্রাউজারে লাইভ এআই কলিং</h2>
      <p style="font-size: 12px; margin-bottom: 10px;">
        ফোনের ব্রাউজার দিয়ে সরাসরি মাইক্রোফোনে এআই-এর সাথে কথা বলুন:
      </p>
      <a href="/voice" class="btn btn-secondary">
        <span>🎙️</span> <span>ব্রাউজারে লাইভ ভয়েস কল চালু করুন</span>
      </a>
    </div>

    <a href="/dashboard" class="btn btn-secondary" style="margin-bottom: 0;">
      <span>←</span> <span>ড্যাশবোর্ডে ফিরে যান</span>
    </a>
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
