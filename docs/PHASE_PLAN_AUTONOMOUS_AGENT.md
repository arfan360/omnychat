# Omnichat Autonomous Multi-Agent System & Companion App — Master Plan

> **স্ট্যাটাস:** Phase 1 বাস্তবায়িত (`2026-12-28`)  
> **টার্গেট হার্ডওয়্যার:** Windows PC (`i5-4670`, `8GB RAM`) + Android Phone (Web/PWA + Native APK)  
> **নীতি:** মাল্টি-ইউজার, শেয়ারেবল, কম খরচ (ফ্রি-টিয়ার অগ্রাধিকার), নিরাপত্তা-প্রথম (অনুমোদন ছাড়া কোনো ঝুঁকিপূর্ণ কাজ নয়)।

---

## ১. হায়ারার্কিকাল মাল্টি-এজেন্ট আর্কিটেকচার (সিঙ্গেল API Key)

আলাদা মডেল/সার্ভার নয় — একটিই API Key দিয়ে **Super Master Agent** কাজের জটিলতা অনুযায়ী (`fast` / `balanced` / `power`) নিচের ৫টি স্পেশালাইজড সাব-এজেন্টকে ডেলিগেট করে (`lib/ai/hierarchical-agent.ts`):

1. **Web Search Agent** (`fast`) — লাইভ ওয়েব সার্চ (Gemini Grounding / Tavily / Serper BYOK); ভারী নিজস্ব ডাটাবেস নয়।
2. **Desktop Vision & Control Agent** (`power`, approval gate) — 720p JPEG (60–70% কোয়ালিটি) স্ক্রিনশট + অন-ডিমান্ড ব্রাউজার/মাউস/কিবোর্ড কন্ট্রোল।
3. **Coding & Studio Agent** (`power`, approval gate) — নির্দিষ্ট Sandbox ফোল্ডারে কোড/সফটওয়্যার তৈরি, বিল্ড ও এরর ফিক্স।
4. **Media/Video Agent** (`balanced`) — লোকাল-ফার্স্ট ভিডিও এডিটিং, সাবটাইটেল ও ফাইল প্রসেসিং।
5. **Communication & Approval Agent** (`fast`, approval gate) — ৪-ধাপের কল/নোটিফিকেশন ফলব্যাক ও স্পষ্ট অনুমতি গ্রহণ।

## ২. ডুয়াল API ও অ্যাডমিন কন্ট্রোল (`BYOK` + `allowAdminApi`)

- **ইউজারের নিজস্ব API (BYOK):** সবসময় সর্বোচ্চ অগ্রাধিকার; এনক্রিপ্টেড (`AES-256-GCM`) অবস্থায় সেভ।
- **অ্যাডমিন টগল (`allowAdminApi`):** ডিফল্টভাবে **`false` (OFF)**। Phase 2-তে `workspaces` টেবিলে নতুন migration যোগ করে প্রতি ইউজার/ওয়ার্কস্পেসে `allow_admin_api boolean default false` এবং `daily_ai_quota integer` যুক্ত হবে।
- Phase 1-এ `/api/assistant/command` কঠোরভাবে `allowAdminApi = false` মেনে চলে — নিজস্ব BYOK কী না থাকলে অ্যাডমিনের কী কখনোই ব্যবহার করে না।

## ৩. ৪-ধাপের কল ও নোটিফিকেশন ফলব্যাক (`lib/notifications/fallback-chain.ts`)

1. **WebRTC + FCM/Web Push** (ফ্রি ইন্টারনেট কল)
2. **Local SIM Gateway** (বিদ্যমান `android/` অ্যাপ দিয়ে সরাসরি সিম কল)
3. **Twilio Backup** (ঐচ্ছিক BYOK — ডিফল্টভাবে বন্ধ)
4. **In-App Card + Push Notification** (সবসময় চালু)

> **নিরাপত্তা শর্ত:** কোনো ধাপেই উত্তর না মিললে টাস্ক `expired_no_action` হবে — কখনোই স্বয়ংক্রিয়ভাবে অনুমোদিত হবে না।

## ৪. ডুয়াল-মোড অডিও লক ও Kill Switch

- **Local Mode:** পিসির সামনে Push-to-Talk / Wake Word দিয়ে লোকাল মাইক সক্রিয়।
- **Call Mode:** রিমোট কল মোডে পিসির লোকাল মাইক হার্ড-মিউট থাকবে।
- **Kill Switch:** মোবাইলে লাল **STOP** বাটন (Phase 1-এ লাইভ) + পিসিতে **`Ctrl+Alt+X`** গ্লোবাল হটকি (Phase 3)।

## ৫. রোডম্যাপ (Phase 1 → Phase 5)

| ফেজ | কাজ | অবস্থা |
|---|---|---|
| **Phase 1** | PWA (`manifest.json`, `sw.js`, `PwaRegistrar`), Push রেডি, `/assistant` ভয়েস কমান্ড হাব, `/api/assistant/command`, সাইডবার ও মোবাইল ড্রয়ার ফিক্স | **সম্পন্ন** |
| **Phase 2** | DB Migration (`0014` — `allow_admin_api`, `daily_ai_quota`, `auth_refresh_tokens`), Unified Auth (`Cookie + Bearer`), Admin Console টগল UI, লাইভ Web Search ও Sandbox Coding টুল | **সম্পন্ন** |
| **Phase 3** | DB Migration (`0015` — `agent_tasks`, `desktop_devices`), Supabase Realtime/SSE লাইভ সিঙ্ক, Lightweight `desktop-helper/companion.mjs` v2 (720p JPEG, `Ctrl+Alt+X` Kill Switch, Call Mode hard-mute) | **সম্পন্ন** |
| **Phase 4** | DB Migration (`0016` — `push_subscriptions`, `task_approval_attempts`), VAPID Web Push, ৪-ধাপের কল/নোটিফিকেশন ফলব্যাক ইঞ্জিন, টাইমআউট গার্ড (`expired_no_action`) | **সম্পন্ন** |
| **Phase 5** | Hybrid Android App v2 (`OmnichatHybridScreen.kt` WebView + `OmnichatNative` Kotlin ব্রিজ + Kill Switch + WakeLock + SIM Gateway) | **কোড সম্পন্ন (CI/Android Studio APK বিল্ড বাকি)** |
