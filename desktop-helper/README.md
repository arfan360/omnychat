# Omnichat Desktop Helper Agent

আপনার কম্পিউটারে ব্রাউজার বন্ধ থাকলেও ব্যাকগ্রাউন্ডে নির্দিষ্ট ফোল্ডার **অটো-ওয়াচ** করে নতুন ভিডিও সরাসরি আপনার Omnichat ওয়ার্কস্পেসে পাঠায় এবং **অফিসিয়াল API** (Facebook, YouTube Data API v3, WhatsApp Business Cloud, TikTok Content Posting API v2)-তে আপলোড করে।

## চালানোর নিয়ম (মাত্র ৩ ধাপ)

1. ড্যাশবোর্ডে **`/command-agent` → 🎬 ভিডিও API** ট্যাবে যান।
2. **"ডেস্কটপ হেল্পার (অটো-ফোল্ডার ওয়াচার)"** কার্ড থেকে তৈরি করা `config.json` কপি করুন।
3. এই ফোল্ডারে `config.json` নামে সেভ করে **`start-windows.bat`** ডাবল-ক্লিক করুন (অথবা টার্মিনালে চালান `node watcher.mjs`)।

> কোনো অতিরিক্ত `npm install` লাগে না — শুধু Node.js থাকলেই চলবে!

## ইন্টারেক্টিভ কমান্ড
- `status` — সার্ভার সংযোগ ও চালু প্ল্যাটফর্ম দেখুন
- `scan` — এখনই ফোল্ডার স্ক্যান করুন
- `upload C:\path\to\video.mp4` — নির্দিষ্ট ভিডিও সরাসরি আপলোড করুন
- `open youtube` / `open facebook` / `open tiktok` / `open whatsapp` / `open studio` — সরাসরি ব্রাউজারে খুলুন
- `quit` — বন্ধ করুন
