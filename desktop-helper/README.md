# Omnichat Desktop Helper & Companion v2

হালকা কম্পিউটার এজেন্ট (**i5-4670 / 8GB RAM** উপযোগী — কোনো ভারী `npm install` বা সবসময় চালু থাকা Chromium লাগে না)।

## ১. Desktop Companion v2 (`companion.mjs`) — রিয়েল-টাইম কন্ট্রোল
- **Realtime SSE স্ট্রিম:** ভারী পোলিং ছাড়াই সার্ভার থেকে সাথে সাথে কমান্ড পায় (`Supabase Realtime` কী `.env`-এ বসালে মাল্টি-ইনস্ট্যান্স ব্রডকাস্টও চালু হয়)।
- **720p JPEG স্ক্রিনশট (60–70% কোয়ালিটি):** বিল্ট-ইন Windows PowerShell দিয়ে `1280×720 JPEG` (ডিফল্ট `65%`) কম্প্রেস করে পাঠায় — RAM ও Vision API খরচ কম।
- **On-Demand Browser:** সবসময় ব্রাউজার চালু না রেখে শুধু `open_url` / `browser_task` এলেই খোলে।
- **Global Kill Switch:** যেকোনো উইন্ডো থেকে **`Ctrl+Alt+X`** চাপলেই ১ সেকেন্ডে সব কাজ থেমে যাবে এবং সার্ভারে `kill_switch` ব্রডকাস্ট হবে।
- **Dual-Mode Audio Lock:** `call` মোডে লোকাল মাইক সবসময় **Hard-Muted** থাকে।

### চালানোর নিয়ম
1. `config.example.json` কপি করে `config.json` বানান ও `/command-agent → ভিডিও API` থেকে `desktopToken` বসান।
2. **`start-companion.bat`** ডাবল-ক্লিক করুন (অথবা টার্মিনালে `node companion.mjs`)।
3. টার্মিনাল কমান্ড: `status | shot | local | call | stop | resume | open <url> | quit`

## ২. ভিডিও অটো-ফোল্ডার ওয়াচার (`watcher.mjs`)
আগের ভিডিও আপলোড ওয়াচার আলাদাভাবে **`start-windows.bat`** (`node watcher.mjs`) দিয়ে আগের মতোই চলবে।
