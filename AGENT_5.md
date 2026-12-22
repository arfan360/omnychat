# AGENT_5.md — Omnichat v5: AI Business & Creator Operating System (SaaS Super-App Blueprint)

> **তারিখ:** ২২ ডিসেম্বর ২০২৬
> **পূর্ববর্তী ডকুমেন্ট:** [`AGENT_4.md`](AGENT_4.md) (Phase 1, 2 ও 3-এর ৬৮টি লাইভ Supabase টেবিল ও ১৫৮টি রুট)
> **নতুন লক্ষ্য:** একক **Modular Studio Super-App** — একটিই লগইন, একটিই ক্রেডিট ওয়ালেট, একটিই কাস্টমার ডাটাবেস ও একটিই শেয়ার্ড AI ব্রেইন (`lib/ai/super-app-brain.ts`), যার ভেতরে আলাদা আলাদা স্টুডিও মডিউল থাকবে।

---

## ১. মডুলার Super-App হাই-লেভেল আর্কিটেকচার

```mermaid
flowchart TD
    subgraph Core["Shared Core (একক ভিত্তি)"]
        AUTH["Auth + Multi-Tenant RBAC (withTenantContext)"]
        WALLET["Unified Credit Wallet & Separate Studio Metering"]
        CRM["Unified Customer DB (customer_profiles + Orders)"]
        BRAIN["Shared AI Brain (lib/ai/super-app-brain.ts + Caching)"]
    end

    subgraph Studios["আলাদা আলাদা স্টুডিও মডিউল"]
        S1["Studio 1: Omnichannel Inbox & 10-Platform Social Hub"]
        S2["Studio 2: AI Sales, Commerce, Fraud & Courier OMS"]
        S3["Studio 3: Real-Time Voice AI (VAD + Auto Call)"]
        S4["Studio 4: AI Video Editor & YouTube Studio (Local-First / Zero-Cloud)"]
        S5["Studio 5: AI Website Builder & Monaco/Sandpack Coding Studio"]
        S6["Studio 6: BI, Net Profit, Suppliers, B2B Reseller & Bookings"]
    end

    subgraph Infra["Infrastructure"]
        PG[("Supabase Postgres (73 live tables + pgvector)")]
        REDIS["Redis + BullMQ / Upstash QStash + Vercel Cron"]
        STORE["Device Local Storage (Videos — Zero Cloud) + Cloudinary (Small Images/Proofs)"]
    end

    Core --> Studios
    Studios --> Infra
```

### প্রস্তাবিত ফোল্ডার স্ট্রাকচার (বিদ্যমান কোডবেসের সাথে সামঞ্জস্যপূর্ণ)
```text
app/
  (dashboard)/
    inbox/             # Studio 1: Unified Inbox (Done/Snooze/Server Search)
    orders/            # Studio 2: OMS + Fraud Checker + Coupons + Couriers
    tickets/           # Support Tickets, Returns & Verified Reviews
    agent-desk/        # No-code Instruction Versions & Unanswered Questions
    voice/             # Studio 3: Live Voice, VAD, Android Gateway
    command-agent/     # Media, Social Video & Ads Studio
    social-hub/        # Studio 1+: 10-Platform Adapter Registry & Content Calendar
    video-studio/      # Studio 4: AI Video Studio (Jobs, SEO/Script, Browser Preview)
    web-studio/        # Studio 5: AI Website Builder & Split-Pane Code/Preview Studio
    sites/[slug]/      # Published Sandboxed Landing Page Renderer
    profit/            # Studio 6: Net Profit Tracker (COGS/Ads/Returns)
    suppliers/         # Suppliers & Low-Stock Restock Alerts
    resellers/         # B2B Reseller Panel + Automated Escrow & Settlement Ledger
    bookings/          # Service Business Appointments
    feature-requests/  # In-App Feature Requests & Votes
  api/
    studio/generate/   # Unified AI Brain for Video SEO & Prompt-to-Website
    cron/              # maintenance + daily-briefing
lib/
  ai/
    agent.ts           # Upgraded Sales Agent (Sir/Ma'am, 30-item Vision, Auto Unanswered Log)
    super-app-brain.ts # Shared AI Brain across Sales / Video / Web Builder
    provider.ts        # Multi-provider router (Gemini, OpenAI, Anthropic, Groq, OpenRouter)
    cross-channel-memory.ts
  social/
    adapter.ts         # Universal 10-Platform Social Media Adapter Interface
    oauth.ts           # YouTube & TikTok OAuth
    ads-and-comments.ts
  courier/
    steadfast.ts | pathao.ts | redx.ts | fraud-aggregator.ts | area-router.ts
  voice/
    vad.ts | order-confirm-call.ts | cloning.ts
extensions/
  meta-business-suite/ # Manifest V3 Chrome Extension
```

---

## ২. Universal 10-Platform Social API Adapter Pattern

`lib/social/adapter.ts` একটি অভিন্ন ইন্টারফেস নির্ধারণ করে (`connect`, `publishPost`, `replyComment`, `sendMessage`, `fetchComments`, `getCapabilities`):

| প্ল্যাটফর্ম | বর্তমান স্ট্যাটাস | নোট |
|---|---|---|
| **Facebook / Messenger** | Live Code | OAuth, webhook, cards, quick replies, comment reply (Vercel env বাকি) |
| **Instagram** | Live Code | Webhook + DM + echo guard (Meta App Review বাকি) |
| **WhatsApp Business** | Live Code | Cloud API webhook + interactive button + media STT |
| **Telegram** | Live Code | Bot webhook + outbound + Daily Briefing |
| **Website Live Chat** | Live Code | Widget + 4s live human-reply polling + Human mode |
| **YouTube** | Partial (OAuth + Upload) | `lib/social/oauth.ts` + `video-publisher.ts` + AI SEO generator |
| **TikTok** | Partial (OAuth + Upload) | `lib/social/oauth.ts` + `video-publisher.ts` |
| **LinkedIn** | Planned Adapter | Interface ready; `LINKEDIN_CLIENT_ID`/`SECRET` + API review দরকার |
| **X (Twitter)** | Planned Adapter | Interface ready; OAuth 2.0 PKCE + paid API tier দরকার |
| **Pinterest / Threads** | Planned Adapter | Interface ready; Meta Threads API / Pinterest v5 review দরকার |

---

## ৩. কোর ডাটাবেস স্কিমা (৭৩টি লাইভ টেবিল — `0011_v5_escrow_and_studios.sql` অ্যাপ্লাইড)

**ইতিমধ্যেই লাইভ Supabase-এ তৈরি (৭৩টি টেবিল, `RLS_OFF=0`, `NO_POLICY=0`):**
- Auth/Core/Tenants, Channels/Inbox (`conversations.snooze_until` যুক্ত), AI/RAG, Orders/Coupons/Leads, SMS Accounting, Voice/WebRTC, Billing/Wallet/Ledger, v4 Phase 2/3-এর ১৭টি টেবিল (`customer_profiles`, `support_tickets`, `return_requests`, `product_reviews`, `loyalty_ledger`, `fraud_check_cache`, `ad_spend_daily`, `notifications`, `unanswered_questions`, `agent_instruction_versions`, `courier_area_stats`, `suppliers`, `restock_alerts`, `live_commerce_sessions`, `resellers`, `service_bookings`, `feature_requests`), **এবং v5-এর নতুন ৫টি টেবিল (`0011_v5_escrow_and_studios.sql` / `db/schema.v5.ts`):**
  1. `reseller_escrow_ledger` — B2B রিসেলার কমিশন এসক্রো (`held → released → settled` / `reversed`, transaction-safe)
  2. `social_accounts` — ১০টি প্ল্যাটফর্মের unified OAuth token, scopes, status, token expiry
  3. `scheduled_posts` — কনটেন্ট ক্যালেন্ডার ও মাল্টি-প্ল্যাটফর্ম পোস্ট শিডিউলিং (`media_urls`, `caption`, `platforms[]`, `scheduled_at`, `publish_status`)
  4. `video_jobs` — ভিডিও স্টুডিও জব ও অটো-ক্লিপার (`source_url`, `output_url`, `duration_sec`, `subtitle_lang`, `script_and_seo`, `status`)
  5. `web_projects` — প্রম্পট-টু-ওয়েবসাইট ও স্প্লিট-পেন কোড প্রজেক্ট (`slug`, `custom_domain`, `html_code`, `catalog_synced`, `deployed_url`, `status`)

**পরবর্তী ইনফ্রাস্ট্রাকচার আপগ্রেড (বাকি):**
- **Catalog `pgvector` কলাম:** `products.embedding vector(1536)` (বড় ক্যাটালগের নির্ভুল ছবি ও সিম্যান্টিক সার্চের জন্য)
- **আলাদা Studio Usage Metering:** বিদ্যমান `usage_ledger.channel_type`-এ আলাদা রেট (`chat`, `comment`, `image`, `voice_min`, `video_min`, `web_builder_token`)।

---

## ৪. ৪-ধাপের Super-App রোডম্যাপ

| ধাপ | বিষয় | বর্তমান অবস্থা |
|---|---|---|
| **Phase 1** | MVP ও আয় শুরু: Unified Inbox (৪ চ্যানেল), AI Sales Agent, Image Recognition, OMS, Fraud Checker, 24/7 Caching, Pay-as-you-go Billing | **কোর তৈরি ও ভেরিফাইড** (Git push + Vercel deploy বাকি) |
| **Phase 2** | অল সোশ্যাল হাব ও ভয়েস AI: YouTube, TikTok, Telegram, LinkedIn, X API, Post Scheduling, Live Commerce ও VAD Voice AI | **`/social-hub` + `social_accounts` + `scheduled_posts` + YouTube/TikTok/Telegram + VAD তৈরি**; LinkedIn/X/Pinterest/Threads লাইভ OAuth ও App Review বাকি |
| **Phase 3** | AI Video Studio (**Local-First / Zero-Cloud**): কোনো সার্ভারে বা ক্লাউডে ভিডিও সেভ হবে না — কম্পিউটার বা মোবাইলের লোকাল ফাইলেই ভিডিও থাকবে, এজেন্ট লোকাল ফাইল পড়ে মেটাডেটা/স্ক্রিপ্ট/SEO/এডিট প্ল্যান তৈরি করে সরাসরি লোকাল ডিভাইসেই আউটপুট সেভ করবে | **`/video-studio` + `LocalExporterPanel.tsx` + `lib/video/subtitle-utils.ts` + `trim_subtitle` (FFmpeg) তৈরি** — ব্রাউজার/মোবাইলে জিরো-আপলোড ট্রিম + সাবটাইটেল এক্সপোর্ট (`.mp4`/`.webm` + `.srt`) ও লোকাল PC FFmpeg দিয়ে আসল H.264 `.mp4` + হার্ড-বার্ন সাবটাইটেল এখন লাইভ |
| **Phase 4** | AI Website Builder & Coding Studio: Prompt-to-website, split-pane code editor + live preview, `/sites/[slug]` publish, custom domain DNS | **`/web-studio` + `/api/studio/web-projects` + `/sites/[slug]` + `web_projects` তৈরি**; Monaco/Sandpack বান্ডেল ও কাস্টম ডোমেইন DNS অটোমেশন বাকি |

---

## ৫. Meta, YouTube ও TikTok App Review চেকলিস্ট (আগেই প্রস্তুত রাখুন)

### Meta (Facebook, Instagram, WhatsApp, Threads)
- **Business Verification:** ট্রেড লাইসেন্স / TIN / ব্যাংক স্টেটমেন্ট + অফিসিয়াল ডোমেইন ইমেইল।
- **Privacy Policy, Terms & Data Deletion URL:** লাইভ HTTPS পাতা (যেমন `/privacy`, `/terms`, `/data-deletion`)।
- **Screencast ভিডিও (প্রতিটি স্কোপের জন্য):** `pages_messaging`, `pages_read_engagement`, `pages_manage_engagement`, `instagram_manage_messages`, `pages_manage_posts`, `publish_video`।
- **Webhook HTTPS URL + Test User Credentials** রিভিউয়ারদের লগইন করে টেস্ট করার জন্য।

### YouTube (Google Cloud OAuth Verification)
- **Authorized Redirect URI:** `https://omnychat-3m35.vercel.app/api/auth/oauth/youtube/callback`।
- **Scopes Justification + Demo Video:** `youtube.upload`, `youtube.readonly` কেন দরকার তার ইংরেজি ডেমো ভিডিও।
- **Homepage + Privacy Policy:** ডোমেইন মালিকানা Google Search Console-এ ভেরিফাইড।
- **Quota Increase Request:** ডিফল্ট ১০,০০০ ইউনিট/দিন (প্রতি ভিডিও আপলোডে ~১,৬০০ ইউনিট → দিনে ~৬টি ভিডিও)।

### TikTok for Developers (Content Posting API v2)
- **Verified App Domain + Privacy/Terms URL**।
- **Direct Post Audit:** আনঅডিটেড অ্যাপে ভিডিও শুধু `SELF_ONLY` (private) হিসেবে আপলোড হয়; পাবলিক পোস্টের জন্য UI কম্প্লায়েন্স ডেমো (ক্যাপশন এডিট, প্রাইভেসি সিলেক্টর, ডিসক্লোজার টগল) দিয়ে অডিট পাস করতে হয়।
- **Callback URL:** `https://omnychat-3m35.vercel.app/api/auth/oauth/tiktok/callback`।

---

## ৬. AI Agent Upgrade লগ (v5 — ২২ ডিসেম্বর ২০২৬)
- `lib/ai/agent.ts`: ডাইনামিক **স্যার/ম্যাম** সম্বোধন (`inferGenderHint`/`salutationForGender`), ইমেজ রিকগনিশনে **৩০টি প্রোডাক্ট পর্যন্ত ক্যাটালগ কভারেজ**, ভুল `matchedProduct` মেমোরি পলিউশন বন্ধ, `messages` query-তে `workspaceId` ফিল্টার, এবং **অজানা প্রশ্নে অটো `unanswered_questions` লগিং** (`/agent-desk`-এ জমা হয়)।
- `lib/ai/super-app-brain.ts` + `/api/studio/generate`: একক AI ব্রেইন থেকে Video SEO/Script ও ক্যাটালগ-সিঙ্কড Landing Page HTML জেনারেশন।
- `lib/social/adapter.ts`: ১০-প্ল্যাটফর্ম Universal Social Adapter ইন্টারফেস ও honest capability registry।

---

## ৭. ৭টি সুপার-অ্যাপ আপগ্রেড (v5.1 — সিঙ্গেল API কী শেয়ার্ড মাল্টি-এজেন্ট আর্কিটেকচার)

> **মূল নীতি (Single BYOK Auto-Splitting):** মালিককে আলাদা আলাদা ৫–৬টি API কী দিতে হবে না। **Settings → AI Provider-এ একটিই API কী** (Gemini / OpenAI / Claude / Groq / OpenRouter) যোগ করলেই `lib/ai/supervisor.ts` স্বয়ংক্রিয়ভাবে **সবগুলো বিশেষজ্ঞ এজেন্টের মধ্যে** একই কী শেয়ার করে কাজের জটিলতা অনুযায়ী (`fast` / `balanced` / `power`) রাউট করে নেবে।

| # | আপগ্রেড মডিউল | আর্কিটেকচার ও বাস্তবায়ন অবস্থা |
|---|---|---|
| **১** | **মাল্টি-এজেন্ট সুপারভাইজার সিস্টেম** | `lib/ai/supervisor.ts` + `/api/supervisor` + `/supervisor` পেজ। ১টি কী দিয়ে ৬ জন বিশেষজ্ঞ: **Sales Agent**, **Video Director**, **Coding Architect**, **Accounts & Report**, **Ad Manager**, **Market Trend Strategist** (একই DB মেমোরি শেয়ার করে)। |
| **২** | **অটোনোমাস AI অ্যাড ম্যানেজার** | `ad_manager` বিশেষজ্ঞ এজেন্ট (`ROAS`/`CPA` অ্যানালাইসিস ও অ্যাড কপি ভ্যারিয়েন্ট) + বিদ্যমান `lib/social/ads-and-comments.ts` (Meta & TikTok Ads paused draft approval)। অটো বাজেট পরিবর্তনে সবসময় human approval বাধ্যতামূলক। |
| **৩** | **ভিজ্যুয়াল অটোমেশন ওয়ার্কফ্লো বিল্ডার** | `/api/workflows` (Rule graph JSON: trigger → conditions → actions) + `automation_rules` DB টেবিল + `/supervisor` ওয়ার্কফ্লো ট্যাবে **Visual Node Flow Diagram** (`Trigger → শর্ত → অ্যাকশন`, লাইভ প্রিভিউসহ)। *(ড্র্যাগ-অ্যান্ড-ড্রপ ক্যানভাস `@xyflow/react` পরের UI আপগ্রেডে যুক্ত করা যাবে।)* |
| **৪** | **বাংলা আঞ্চলিক ভাষা ও লাইভ সেন্টিমেন্ট** | `analyzeSentimentAndDialect()` (`lib/ai/supervisor.ts`) — **চট্টগ্রামী, সিলেটি, নোয়াখালী, বাংলিশ, শুদ্ধ বাংলা ও ইংরেজি** বোঝা + মুড (`happy`, `urgent`, `frustrated`, `angry`, `neutral`) সরাসরি `lib/ai/agent.ts`-এ লাইভ ইঞ্জেক্ট করা হয়েছে। |
| **৫** | **AI মার্কেট ট্রেন্ড ও কম্পিটিটর ওয়াচ** | `trend_watch` বিশেষজ্ঞ এজেন্ট (বিক্রি ও ক্যাটাগরি ডাটা পড়ে আগামী সপ্তাহের স্টক ও ভিডিও টপিক সাজেশন দেয়)। |
| **৬** | **টেমপ্লেট ও এজেন্ট মার্কেটপ্লেস** | `/api/marketplace` (ইন্ডাস্ট্রি প্রম্পট প্যাক: ফ্যাশন শপ, ফার্মেসি, কোচিং সেন্টার; অটোমেশন ও ল্যান্ডিং টেমপ্লেট) — ১ ক্লিকে নিজের ওয়ার্কস্পেসে ইনস্টল করা যায়। *(পেমেন্ট কমিশন চেকআউট পরের ধাপে।)* |
| **৭** | **এন্টারপ্রাইজ সিকিউরিটি, BYOK ও PWA** | একক BYOK AES-256-GCM এনক্রিপশন, RBAC (`owner`/`admin`/`agent`), অডিট লগ (`super_admin_audit_logs` + `ai_activity_log`), এবং `public/manifest.json` (মোবাইল PWA ইনস্টলেশন)। *(অটোমেটেড অফ-সাইট এনক্রিপ্টেড DB ব্যাকআপ ক্রন পরের ধাপে — ভিডিও কখনোই ক্লাউড/সার্ভারে থাকবে না, শুধু লোকাল ডিভাইসে থাকবে।)* |

---

## ৮. অনুমোদন-ভিত্তিক স্মার্ট অপারেশন ও গভীর ভয়েস টোন বিশ্লেষণ (v5.2 — ২২ ডিসেম্বর ২০২৬)

> **কঠোর নিরাপত্তা ও মানব-অনুমোদন নীতি:** ডায়নামিক প্রাইসিং ও অটো 3PL ফুলফিলমেন্ট **কখনোই মালিকের অনুমতি ছাড়া স্বয়ংক্রিয়ভাবে দাম বদলাবে বা পার্সেল পাঠাবে না**। প্রতিটি প্রস্তাব আগে `pending_ai_actions` টেবিলে জমা হবে, মালিক `Approve` করলেই তবেই কার্যকর হবে।

| # | মডিউল | ফাইল ও কার্যপদ্ধতি |
|---|---|---|
| **১** | **ডায়নামিক ইনভেন্টরি ও সিজনাল প্রাইসিং (অনুমোদন সাপেক্ষে)** | `lib/ai/dynamic-pricing.ts` + `/api/approvals/smart-actions` + `/smart-ops`। স্টক, গত ১৪–৩০ দিনের ডিমান্ড এবং সিজন দেখে প্রস্তাব তৈরি করে (*“ভাই, এখন এটা করলে ভালো হয়, করবো কিনা?”*) → `pending_ai_actions` (`toolName: "dynamic_price_change"`) → **Approve** হলেই `products.price` আপডেট ও ক্যাটালগ ক্যাশ রিফ্রেশ হয়। |
| **২** | **অটোমেটিক ফুলফিলমেন্ট ও 3PL কানেক্টিভিটি (অনুমোদন সাপেক্ষে)** | `lib/fulfillment/auto-3pl.ts` + `/api/approvals/smart-actions` + `/smart-ops`। অর্ডার কনফার্ম হলে পিকিং/প্যাকেজিং মেনিফেস্ট ও 3PL কুরিয়ার/ওয়্যারহাউস ডিসপ্যাচ প্রস্তাব (`toolName: "auto_fulfillment_dispatch"`) জমা হয় → **Approve** হলেই অর্ডার `processing`/`in_transit`-এ যায় এবং কানেক্টেড 3PL/কুরিয়ারে (`Steadfast` / `Pathao` / `RedX` বা webhook) নির্দেশনা যায়। |
| **৩** | **লোকাল ডাইরেক্ট ও গভীর ভয়েস টোন বিশ্লেষণ (Real-time Pace & Style)** | `lib/voice/tone-analyzer.ts` (টেক্সট + অ্যাকোস্টিক RMS এনার্জি/স্পিচ রেট + আঞ্চলিক টান) → গ্রাহক **খুশি / রাগী / বিরক্ত / তাড়াহুড়োয়** তা নির্ণয় করে রিয়েল-টাইমে **`speechRate` (`0.88x–1.18x`)**, **`pitch`**, **`maxSentences`** এবং টোন নির্দেশনা দেয় (সরাসরি `voice/session/turn` ও `Smart Ops` লাইভ টেস্টারে সংযুক্ত)। |
| **৪** | **রিসেলার অটোমেটেড এসক্রো ও কমিশন সেটেলমেন্ট (B2B Escrow Ledger)** | `lib/resellers/escrow.ts` + `/api/resellers/escrow` + `/resellers` (Escrow ট্যাব)। অর্ডার বুক হলে কমিশন **`held` (এসক্রো)** অবস্থায় জমা হয় → ডেলিভারি নিশ্চিত হলে **`released`** (মোট আয়ে যোগ) → রিটার্ন/বাতিল হলে **`reversed`** → মালিক পে-আউট রেফারেন্স দিলে **`settled`** (মোট পরিশোধিতে যোগ, সিঙ্গেল DB transaction + atomic status guard)। |

---

## ৯. জিরো-ক্লাউড, লোকাল-ফার্স্ট ভিডিও নীতি (Local-First Video Architecture)

> **মালিকের চূড়ান্ত সিদ্ধান্ত (২২ ডিসেম্বর ২০২৬):** ভিডিও সংরক্ষণের জন্য কোনো আলাদা ক্লাউড বা সার্ভার স্টোরেজ (Cloudflare R2, S3 ইত্যাদি) ব্যবহার করা হবে **না**।
- **কম্পিউটার ব্যবহারকারী:** ভিডিও সবসময় ব্যবহারকারীর কম্পিউটারের লোকাল ফোল্ডার/স্টোরেজেই থাকবে (`local-scan` / `desktop-sync` / ব্রাউজার ফাইল পিকার)।
- **মোবাইল ব্যবহারকারী:** ভিডিও সবসময় ব্যবহারকারীর মোবাইলের ফাইল/স্টোরেজেই থাকবে।
- **সার্ভার ও AI-এর ভূমিকা:** সার্ভারে কোনো ভিডিও বাইট জমা হবে না। ব্রাউজার/ডিভাইস শুধু হালকা তথ্য (ফাইলের নাম, দৈর্ঘ্য, রেজোলিউশন, টপিক, স্ক্রিপ্ট/ট্রান্সক্রিপ্ট) ডাটাবেসের `video_jobs` টেবিলে রাখে; এডিটিং প্ল্যান, AI SEO, টাইটেল, ট্যাগ ও সাবটাইটেল ড্রাফট তৈরি করে **সরাসরি ব্যবহারকারীর লোকাল ডিভাইসেই** সেভ/ডাউনলোড হয়।
- **ছোট ইমেজ/প্রুফ:** শুধু ছোট প্রোডাক্ট ছবি, স্ক্রিনশট ও ডেলিভারি প্রুফের জন্য বিদ্যমান Cloudinary ব্যবহৃত হবে — বড় ভিডিওর জন্য নয়।

