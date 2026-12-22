# AGENT_4.md — Omnichat v4: সম্পূর্ণ মাস্টার আর্কিটেকচার, সৎ অডিট রিপোর্ট ও ডেভেলপমেন্ট রোডম্যাপ

> **তারিখ:** ২২ ডিসেম্বর ২০২৬
> **প্রজেক্ট:** `omnichat` (বাংলাদেশের ই-কমার্স ও এফ-কমার্স ব্যবসার জন্য অল-ইন-ওয়ান Omnichannel AI Inbox, AI Sales & Voice Agent, Customer Fraud Checker & Order Management SaaS)
> **লাইভ প্রোডাকশন URL:** `https://omnychat-3m35.vercel.app` (Vercel Project: `omnychat-3m35`)
> **ডাটাবেস (লাইভ):** Supabase Postgres (`aws-0-eu-central-1.pooler.supabase.com:6543`, Transaction Pooler, `prepare: false`) — **৫১টি টেবিল**
> **এই ফাইল সম্পর্কে:** এটি পূর্ববর্তী [`AGENT.md`](AGENT.md)-এর আপগ্রেডেড **v4 মাস্টার ডকুমেন্ট**। এখানে কোনো কাল্পনিক/অনুমানভিত্তিক দাবি নেই — প্রতিটি স্ট্যাটাস সরাসরি সোর্স কোড ও লাইভ ডাটাবেস চেক করে লেখা।

---

## ০. মূল নীতি (কখনোই ভাঙা যাবে না)

```text
No Permission = No Access
No Data = No Guessing (জিরো হ্যালুসিনেশন — দাম/স্টক/ডিসকাউন্ট সবসময় DB থেকে)
Wrong Tenant = No Access (প্রতিটি query + update-এ workspaceId + withTenantContext)
Sensitive Action = Server-Side Validation & Approval
No Fake Features = Mock/Simulation কখনোই "Live/Connected" হিসেবে দেখানো যাবে না
No Silent Fallbacks = Missing API key হলে স্পষ্ট এরর, নকল ডেটা নয়
```

**সতর্কতা (Next.js 16):** এই প্রজেক্ট Next.js `16.3.5` + React `19.2.8` + Drizzle ORM `0.45.2` + Vercel AI SDK `7.0.107` ব্যবহার করছে। কোড লেখার আগে `AGENTS.md`-এর নির্দেশ অনুযায়ী প্রয়োজনীয় `node_modules/next/dist/docs/` গাইড দেখে নিন।

---

## ১. বর্তমান টেক স্ট্যাক ও লাইভ ইনফ্রাস্ট্রাকচার অবস্থা

| লেয়ার | বর্তমান অবস্থা (ভেরিফাইড) | নোট / সমস্যা |
|---|---|---|
| **Framework** | Next.js `16.3.5` (App Router), TypeScript (`npx tsc --noEmit` → **০ এরর**), Tailwind CSS v4 | `AGENT.md`-এ এখনো পুরনো তথ্য ছিল |
| **Database** | Supabase Postgres (`drizzle-orm/postgres-js`, `prepare: false`) — **৫১টি টেবিল** | **২৪টিতে** `FORCE RLS` + policy আছে; **২৭টিতে** RLS ON কিন্তু **০টি policy** |
| **Auth** | Custom `bcryptjs` + `jose` JWT HttpOnly cookie (`lib/auth/session.ts`) | `SUPABASE_JWKS_URL` env-এ থাকলেও কোডে ব্যবহৃত নয় |
| **Secrets at rest** | AES-256-GCM (`lib/security/encryption.ts`, `ENCRYPTION_MASTER_KEY`) | Vercel-এ সেট করা আছে |
| **AI Providers** | Vercel AI SDK `7.0.107` — BYO key (Anthropic/OpenAI/Google/Groq/Mistral/Cohere/OpenRouter) | `lib/ai/provider.ts`-এ অপ্রমাণিত Gemini model ID ও tool-loop বাগ আছে |
| **Queue / Cron** | `@upstash/qstash` (`lib/queue/events.ts`) — env না থাকলে inline fallback | **কোনো `vercel.json` / Cron job নেই**; QStash env Vercel-এ সেট করা হয়নি |
| **Media / Storage** | Cloudinary env সেট আছে (`CLOUDINARY_*`, `/ping` → `ok`), `media_assets` টেবিল আছে | **আপলোড UI/API ফ্লো এখনো তৈরি হয়নি** |
| **Couriers** | Pathao (`lib/courier/pathao.ts` — real), Steadfast (`lib/courier/steadfast.ts` — real + mock fallback) | **RedX এখনো বানানো হয়নি** (শুধু enum/comment) |
| **Meta / Channels** | FB Messenger, Instagram, WhatsApp, Telegram webhooks + Website widget | Vercel-এ `META_APP_ID`/`META_APP_SECRET`/`FACEBOOK_WEBHOOK_VERIFY_TOKEN` এখনো সেট হয়নি |
| **Billing** | Pay-as-you-go wallet & ledger (`lib/billing/metering.ts`) + SSLCommerz + manual bKash/Nagad | Voice minute billing এখনো কাটা হয় না |
| **Vercel Env** | **১৬টি** env var সেট (`Production`, `Preview`, `Development`) | `DATABASE_URL`, Supabase (6), Cloudinary (4), App/Auth (5) |

---

## ২. ক্রিটিকাল সিকিউরিটি ও ডেটা-ইন্টিগ্রিটি বাগ (সবার আগে ঠিক করতে হবে)

এগুলো **P0 ব্লকার** — নতুন ফিচার বানানোর আগে অবশ্যই ফিক্স করতে হবে:

| # | সমস্যা | ফাইল ও লাইন | ঝুঁকি |
|---|---|---|---|
| **S1** | **Cross-Tenant IDOR (AI Copilot):** `messages` query-তে `workspaceId` ফিল্টার নেই, `requireWorkspaceRole` ও Zod validation নেই | `app/api/inbox/copilot/route.ts:19-24` | যেকোনো লগইন ইউজার অন্য টেন্যান্টের `conversationId` জানলে তার মেসেজ পড়তে/সারাংশ করতে পারবে |
| **S2** | **Cross-Tenant Stock Write:** `products` স্টক কমানোর সময় `eq(products.workspaceId, workspaceId)` ফিল্টার নেই | `lib/ecommerce/orders.ts:141-152` | অন্য স্টোরের `productId` দিলে তার স্টক কমে যাবে |
| **S3** | **Public Checkout সম্পূর্ণ ভাঙা:** `/p/[slug]`-এর `ProductCheckoutClient` `/api/orders`-এ POST করে যা সেশন চায় (`401 Unauthorized`), আর `productImage: null` Zod-এ ফেইল করে | `app/p/[slug]/ProductCheckoutClient.tsx:54,69`, `app/api/orders/route.ts:24,71-76` | বাইরের কোনো কাস্টমার প্রোডাক্ট পেজ থেকে অর্ডার করতে পারছে না |
| **S4** | **LLM-Supplied `unitPrice` ট্রাস্ট করা:** `createDirectOrder` DB-এর আসল `products.price`-এর বদলে caller/LLM পাঠানো `unitPrice` দিয়ে টোটাল হিসাব করে | `lib/ecommerce/orders.ts:50-53` | AI হ্যালুসিনেশন বা ম্যালিশিয়াস রিকোয়েস্টে ভুল দামে অর্ডার হতে পারে |
| **S5** | **Customer `.` Takeover (IG/WA/TG) + IG Echo Loop:** Instagram, WhatsApp ও Telegram webhook-এ **কাস্টমার** `.` পাঠালেই AI/Human মোড পাল্টে যায়; IG `is_echo` ইগনোর করে না | `app/api/webhooks/instagram/route.ts:129-133`, `whatsapp/route.ts:144-148`, `telegram/[channelId]/route.ts:136-140` | কাস্টমার নিজেই AI বন্ধ করতে পারবে এবং IG-তে নিজে নিজেকে রিপ্লাই দেওয়ার লুপ হতে পারে |
| **S6** | **WebRTC Signaling আন-অথেনটিকেটেড বাইপাস:** `role === "customer"` হলে auth, rate-limit ও `workspaceId` চেক ছাড়াই signal পড়া/ইনজেক্ট করা যায় | `app/api/voice/webrtc/signal/route.ts:56,114` | কল হাইজ্যাকিং / সিগন্যাল স্পুফিং |
| **S7** | **Arbitrary TTS Proxy:** আন-অথেনটিকেটেড ইউজার যেকোনো `workspaceId` ও `voiceId` পাঠিয়ে ElevenLabs খরচ করাতে পারবে | `app/api/voice/synthesize/route.ts:47-56,68` | API কস্ট অ্যাবিউজ |
| **S8** | **Tracking Page Cross-Tenant Leak:** `/orders/track/[orderNumber]` `workspaceId` ছাড়াই শুধু ৫-ডিজিট `ORD-xxxxx` দিয়ে query করে (৯০ হাজার স্পেস, collision retry নেই) | `app/orders/track/[orderNumber]/page.tsx:14-18`, `lib/ecommerce/orders.ts:95-96` | অন্য স্টোরের কাস্টমারের অর্ডার/ঠিকানা ফাঁস হওয়ার ঝুঁকি |
| **S9** | **Hardcoded OAuth State Secret Fallback:** env না থাকলে `"omnichat-fallback-oauth-secret"` ব্যবহার করে | `lib/meta/oauth.ts:43-45` | OAuth state forgery ঝুঁকি |
| **S10** | **RLS Gap:** ২৭টি টেবিলে RLS ON কিন্তু **০টি policy** (এবং `app/api`-তে ৩৫টি ফাইলে ৬৬টি bare `db.*` কল আছে — `withTenantContext` মাত্র ১৫ জায়গায়) | Live Supabase + `app/api/**` | Defense-in-depth অসম্পূর্ণ; PostgREST/non-superuser অ্যাক্সেসে টেবিল ব্লকড |
| **S11** | **Missing Role/Zod Checks:** `orders/[id]/status` (role check নেই), `inbox/snooze` (role+Zod নেই), `inbox/customer-profile` POST (role+Zod নেই), `inbox/mode` (`nextMode` enum validation নেই) | সংশ্লিষ্ট route ফাইলসমূহ | যেকোনো মেম্বার অর্ডার/পেমেন্ট স্ট্যাটাস বদলাতে পারবে, invalid input-এ ক্র্যাশ |

---

## ৩. কার্যকরী বাগ (যেগুলো তৈরি হয়েছে কিন্তু ঠিকমতো কাজ করছে না)

| # | বাগ | ফাইল ও লাইন |
|---|---|---|
| **B1** | **Knowledge Edit `405 Method Not Allowed`:** UI `PATCH /api/knowledge/items` কল করে, কিন্তু route শুধু `GET, POST, PUT, DELETE` সাপোর্ট করে | `KnowledgeClient.tsx:147` ↔ `app/api/knowledge/items/route.ts` |
| **B2** | **Coupon Double-Discount বাগ:** `free_delivery`-তে `discount = deliveryFee` আবার `finalDeliveryFee = 0` → ২ গুণ ছাড়! আর `fixed = ৳70` হলেও ডেলিভারি ফ্রি হয়ে যায়। `minOrderAmount`, `expiryDate`, `usageLimit` কখনোই চেক হয় না; `apply_coupon` হার্ডকোড `70` ব্যবহার করে; `usageCount` non-atomic | `lib/ecommerce/orders.ts:58-92`, `lib/ai/process-message-job.ts:454-488` |
| **B3** | **AI Tool-Call রেজাল্ট ড্রপ:** `provider.ts` `execute` ছাড়াই `generateText` কল করে; `process-message-job.ts`-এ `track_order`, `apply_coupon` এবং `connectedApps` টুলগুলোর রেজাল্ট ফেলে দেওয়া হয়; `voice/session/turn` টুল রেজাল্ট পুরোপুরি ইগনোর করে | `lib/ai/provider.ts:630-659`, `lib/ai/process-message-job.ts:154-178,524-558`, `app/api/voice/session/turn/route.ts:212-252` |
| **B4** | **Website Widget Human Mode ইগনোর করে ও পোল করে না:** হিউম্যান টেকওভার করলেও AI রিপ্লাই দিতে থাকে, আর মডারেটর রিপ্লাই উইজেটে পৌঁছায় না | `app/api/widget/chat/route.ts:114-124`, `app/widget/page.tsx:353` |
| **B5** | **`book-courier` কাস্টমারকে মেসেজ পাঠায় না:** শুধু `messages` টেবিলে `"system"` রো ইনসার্ট করে, `sendOutboundConversationMessage` কল করে না | `app/api/orders/[id]/book-courier/route.ts:108-118` |
| **B6** | **Orders UI হার্ডকোডেড `"steadfast"` + Delivery Fee:** Pathao বুক করলেও UI `"steadfast"` দেখায়; ম্যানুয়াল অর্ডারে Outside Dhaka (`৳১৩০`) পাঠায় না; নতুন অর্ডারে `items` অ্যারে না থাকায় crash ঝুঁকি | `app/(dashboard)/orders/OrdersClient.tsx:103-131,172-192,364,386,634-641` |
| **B7** | **Pathao City/Zone হার্ডকোড (`1`/`1`) ও Sync অনুপস্থিত:** `sync-courier-updates` শুধু Steadfast পোল করে, আর `"pending"` দেখলেই `in_transit` করে দেয়! | `lib/courier/pathao.ts:88-89`, `app/api/orders/sync-courier-updates/route.ts:79-92` |
| **B8** | **RedX সাইলেন্টলি `"connected"` হয়ে যায়:** `saveLogisticsIntegration`-এ RedX ভেরিফিকেশন ব্রাঞ্চ না থাকায় ডামি কী দিলেও `connected` দেখায় | `lib/courier/workspace-integrations.ts:64-101` |
| **B9** | **Steadfast সাইলেন্ট Demo Mock ফলব্যাক:** কী না থাকলে বা `"placeholder"` থাকলে নকল `STF...`/`CID...` এবং `"in_transit"` ফেরত দেয় | `lib/courier/steadfast.ts:65-83,107-113` |
| **B10** | **Spam মেসেজেও চার্জ ও রিপ্লাই যায়:** স্প্যাম ডিটেক্ট হলেও `processMessageJob` চার্জ কাটে ও অটো-রিপ্লাই পাঠায় | `lib/ai/process-message-job.ts:65-80,135-205` |
| **B11** | **Webhook Idempotency নেই + WA নাম মুছে যাওয়া:** ৪টি ওয়েবহুকের কোনোটিই `externalMessageId` ডিডুপ করে না; WA `onConflictDoUpdate` `displayName: null` দিয়ে পুরনো নাম মুছে দেয়; FB comment sync timeout ঝুঁকি | `app/api/webhooks/*` |
| **B12** | **FB OAuth-এ কমেন্ট স্কোপ নেই + Silent Image Send Fail:** `pages_read_engagement` ও `pages_manage_engagement` স্কোপ মিসিং; FB/IG ইমেজ সেন্ডে `res.ok` চেক করা হয় না | `lib/meta/oauth.ts:104-112`, `lib/meta/client.ts:46-64,381-399` |
| **B13** | **অপ্রমাণিত Gemini Model ID ও `:` স্প্লিট বাগ:** `gemini-3.5/3.6/3.7/3.8-flash` লিস্টে আছে যা 404 দিয়ে দেরি ঘটাবে; `row.label.split(":")` OpenRouter `:free` মডেল ভাঙে | `lib/ai/provider.ts:114-122,294,347-349` |
| **B14** | **Vision ক্যাটালগ স্লাইস বাগ:** টেক্সট না থাকলে `catalog.slice(0, 14)` পাঠায় — ১৪টির পরের প্রোডাক্ট ছবি দিয়ে চিনবে না | `lib/ai/agent.ts:228-232` |
| **B15** | **Leads Update ও Admin Billing রেস:** `POST /api/leads` `name`/`phone`/`dealValue` ইগনোর করে এবং `followUpDate: null` ক্লিয়ার করে না; `admin/billing` ও `sslcommerz/callback` non-atomic status update | `app/api/leads/route.ts:58-76`, `app/api/admin/billing/route.ts:88-96` |
| **B16** | **DeviceStatusBar হার্ডকোডেড LAN IP:** `http://192.168.1.102:3000` | `app/(dashboard)/voice/DeviceStatusBar.tsx:32,60` |
| **B17** | **Capability Matrix স্টেল:** IG/TG/Website এখনো `implemented: false` দেখায় | `lib/channels/capability-matrix.ts:52-101` |

---

## ৪. সম্পূর্ণ ফিচার অডিট ম্যাট্রিক্স (১৩টি মডিউল + ৫টি প্রায়োরিটি পিলার)

লেজেন্ড: **Done** = রিয়েল ও কাজ করছে | **Partial** = আংশিক / গুরুত্বপূর্ণ গ্যাপ | **Broken** = আছে কিন্তু বাগের কারণে কাজ করছে না | **Mock/Stub** = সিমুলেশন / ফেক ফলব্যাক | **Missing** = এখনো তৈরি হয়নি

### ১. ইউনিফায়েড ইনবক্স (Omnichannel Inbox)
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| Messenger, IG, WA, TG, Website Chat এক ইনবক্সে | **Partial** | `InboxClient.tsx` + ৪ webhook + widget কাজ করে, কিন্তু ৮০ চ্যাট হার্ড-ক্যাপ (pagination নেই), widget Human মোড ইগনোর করে |
| সার্চ (নাম, ফোন, অর্ডার নম্বর, চ্যাট টেক্সট) | **Partial** | শুধু লোড করা ৮০টি চ্যাটের client-side নাম/ID ফিল্টার; **অর্ডার নম্বর, ফোন ও মেসেজ বডি সার্চ নেই** |
| Done / Resolved + নতুন মেসেজে অটো-রিওপেন | **Broken / Missing** | DB enum আছে, কিন্তু UI-তে Done বাটন/ফিল্টার নেই; ওয়েবহুক শুধু `status="open"` খোঁজে বলে নতুন চ্যাট তৈরি হয় |
| Later / Snooze + সময়মতো রিমাইন্ডার | **Partial** | `snoozeUntil` সেভ হয়, কিন্তু **কোনো Cron নেই** (ম্যানুয়াল বাটন চাপতে হয়) |
| কাস্টমার সাইডবার (অর্ডার, ফলো-আপ, বুকিং, ফ্রড স্কোর, নোট) | **Partial** | অর্ডার (১০), লোকাল ফ্রড রেট, নোট (২০) আছে; **ফলো-আপ লিস্ট ও বুকিং নেই** |
| টিম অ্যাসাইনমেন্ট + নোটিফিকেশন + আনলিমিটেড টিমমেট | **Partial** | আনলিমিটেড মেম্বার ও অ্যাসাইন API আছে; **ইন-অ্যাপ/পুশ নোটিফিকেশন নেই** |

### ২. AI সেলস এজেন্টের মূল আচরণ
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| Seen → Typing → Reply | **Partial** | শুধু FB Messenger-এ কাজ করে (`lib/meta/client.ts:97-145`); WA/IG/TG-তে fail হয় |
| ভদ্র সালাম + নাম/লিঙ্গ বুঝে "স্যার/ম্যাম" | **Missing** | `BASE_GUARDRAIL_PROMPT`-এ শুধু `"ভাই/আপু"`/`"ভাইয়া"` মিক্স করা |
| মাল্টি-মেসেজ হ্যান্ডলিং (ব্যাচিং/ডিবাউন্স) | **Missing** | প্রতিটি মেসেজ আলাদা আলাদা প্রসেস হয়; কোনো debounce queue নেই |
| কোটেড রিপ্লাই বোঝা (`reply_to` / `context.id`) | **Missing** | কোডবেসে কোনো ইমপ্লিমেন্টেশন নেই |
| ভয়েস মেসেজ বোঝা (STT) | **Done** | Gemini inline audio → Groq Whisper → OpenAI Whisper (`lib/ai/media-intake.ts:215-318`) |
| জিরো হ্যালুসিনেশন | **Partial** | শুধু প্রম্পট-ভিত্তিক রুল; **পোস্ট-ভেরিফিকেশন নেই**, বরং `createDirectOrder` LLM-এর `unitPrice` ট্রাস্ট করে (S4) |
| অপ্রয়োজনে হ্যান্ডওভার না করা | **Done** | প্রম্পট গার্ডরেইল + অভিযোগ/রাগী কাস্টমার এস্কেলেশন (`classifyMessageUrgency`) |

### ৩. প্রোডাক্ট খোঁজা, ইমেজ রিকগনিশন ও প্রোডাক্ট কার্ড
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| ক্যাটালগ থেকে প্রোডাক্ট খোঁজা | **Partial** | টেক্সট ম্যাচিং আছে; তবে embedding/vector search নেই |
| অ্যাডভান্সড ইমেজ রিকগনিশন (কোড ছাড়া ছবি ম্যাচ) | **Partial / Buggy** | Vision পাঠানো হয় (সর্বোচ্চ ১৫ ছবি), কিন্তু টেক্সট না থাকলে **প্রথম ১৪টি প্রোডাক্টেই সীমাবদ্ধ** (B14) |
| Carousel কার্ড ("এটি নিতে চাই" / "বিস্তারিত") | **Partial** | FB Messenger-এ রিয়েল Generic Template; WA/IG/TG প্লেইন টেক্সট, Widget-এ ক্যারোসেল নেই |
| ইনস্ট্যান্ট প্রোডাক্ট পেজ `/p/[slug]` + Buy Now + চ্যাটে বিল | **Broken** | পাবলিক কাস্টমার অর্ডার করলে **401 Unauthorized** + Zod null এরর (S3); গ্যালারি ও stock-out disable নেই |
| অতিরিক্ত ছবি/গাইড ভিডিও + আপসেল/বান্ডেল | **Missing** | `allowUpsell` কলাম অব্যবহৃত; ভিডিও/বান্ডেল স্কিমা বা সেন্ডিং হেল্পার নেই |
| কুইক রিপ্লাই বাটন (M, L, XL) | **Partial** | FB-তে রিয়েল; WA-তে টেক্সট; **IG ও TG-তে পুরোপুরি ড্রপ হয়** |

### ৪. ফেসবুক কমেন্ট, লাইভ কমার্স ও ক্রস-চ্যানেল মেমোরি
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| এক ছবির পোস্ট কমেন্ট → রিপ্লাই + ইনবক্স কার্ড | **Partial** | ওয়েবহুকে রিয়েল কোড আছে, কিন্তু **OAuth কমেন্ট স্কোপ মিসিং** (B12) ও word-match অতিরিক্ত লুজ |
| একাধিক ছবির পোস্ট → দামের রেঞ্জ + ক্যারোসেল | **Missing** | শুধু সিঙ্গেল কমেন্ট ম্যাচিং |
| কমেন্ট রিমাইন্ডার রিপ্লাই (সাড়া না দিলে) | **Missing** | কোনো শিডিউলার নেই |
| ফেসবুক লাইভ অটো-অর্ডার ("Sold" / কোড) | **Missing** | ০ ইমপ্লিমেন্টেশন |
| ক্রস-চ্যানেল কাস্টমার মেমোরি (৫ চ্যানেল একসাথে) | **Missing** | `contacts` চ্যানেল-ভিত্তিক আলাদা (`workspaceId, channelId, externalContactId`) — WA ও FB এক কাস্টমার হিসেবে লিংক হয় না |

### ৫. অর্ডার ম্যানেজমেন্ট সিস্টেম ও ইনভেন্টরি/স্টক
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| ইউনিফাইড অর্ডার টেবিল | **Done (Partial)** | `orders` ও `order_items` আছে; তবে ম্যানুয়াল/AI কাজ করে, `/p/[slug]` ভাঙা (S3) |
| অর্ডারের পর চ্যাটে ডিজিটাল বিল + ট্র্যাকিং লিংক | **Partial** | `/orders/track/[orderNumber]` আছে (তবে S8 লিক); অর্ডার কনফার্মে চ্যাটে অটো বিল/রিসিপ্ট যায় না |
| কুপন সিস্টেম (`%`, `fixed`, `free_delivery`) | **Broken / Partial** | CRUD UI/API নেই + **ডাবল-ডিসকাউন্ট বাগ** (B2) |
| অর্ডার এডিট (কনফার্মের আগে AI / পরে টিম) | **Missing** | কোনো `PATCH/PUT /api/orders/[id]` বা UI এডিট ফর্ম নেই |
| স্ট্যাটাস পাইপলাইন + Payment Due/Collected | **Partial** | API-তে বেশিরভাগ আছে (তবে **`flagged` নেই**), UI ফিল্টার/বাটনে অনেক স্ট্যাটাস বাদ; `paymentStatus` UI কন্ট্রোল নেই |
| স্টক ট্র্যাকিং টগল + লো-স্টক সাপ্লায়ার অ্যালার্ট | **Partial** | স্টক শুধু কমে (ক্যানসেল/রিটার্নে ফেরে না, টগল নেই); সাপ্লায়ার টেবিল/রিস্টক অ্যালার্ট পাঠানো নেই |
| Meta Pixel ও CAPI (`Purchase` ইভেন্ট) | **Done (Partial)** | `lib/meta/capi.ts` রিয়েল; তবে শুধু `delivered`-এ ফায়ার হয় (কনফার্মেশনে নয়), ডুপ্লিকেট ফায়ার প্রটেকশন ফ্ল্যাগ নেই |

### ৬. ফ্রড ডিটেকশন, কুরিয়ার API ও পেমেন্ট ভেরিফিকেশন
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| ফ্রড চেকার প্যানেল (Pathao/Steadfast/RedX বাহ্যিক API) | **Missing (Internal-only)** | শুধু লোকাল `orders` টেবিল চেক করে; বাহ্যিক কুরিয়ার ফ্রড API কল হয় না; `/orders`-এ সার্চ UI নেই |
| হাই-রিস্ক কাস্টমারে অটো অ্যাডভান্স পেমেন্ট | **Partial** | AI শুধু টেক্সট মেসেজ দেয় — অর্ডার `on_hold` বা অ্যাডভান্স এনফোর্স করে না |
| ডুপ্লিকেট ও ফেক অর্ডার ব্লকার (ফোন/IP/ঠিকানা) | **Missing** | IP কলাম, velocity চেক, `flagged` স্ট্যাটাস কিছুই নেই |
| অটো bKash / Nagad TrxID ভেরিফিকেশন (কাস্টমার অর্ডার) | **Missing** | `orders`-এ `trxId`/`paymentScreenshotUrl` নেই (বর্তমান TrxID শুধু SaaS ওয়ালেট বিলিংয়ের জন্য) |
| এলাকাভিত্তিক বেস্ট কুরিয়ার সাজেশন | **Missing** | কোনো এরিয়া সাকসেস-রেট অ্যানালাইসিস নেই |
| কুরিয়ার API: Pathao / Steadfast / RedX | **Partial** | Pathao: Real (B7); Steadfast: Real + Mock fallback (B9); **RedX: Stub (B8)** |
| ১-ক্লিক বুকিং + অটো ট্র্যাকিং আপডেট + রিভিউ রিকোয়েস্ট | **Partial** | বুকিং আছে (B5 বাগ); ট্র্যাকিং সিংক শুধু Steadfast ও **কোনো Cron নেই**; রিভিউ রিকোয়েস্ট আছে |

### ৭. রিয়েল-টাইম ভয়েস AI ও VAD
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| ওয়েব লাইভ ভয়েস কল (ব্রাউজার) + WebRTC | **Partial** | টার্ন-বেজড Web Speech API আছে; `webrtc/signal` (S6 বাগ) |
| **রিয়েল-টাইম VAD ও Barge-in / Interruption** | **Missing (Fake Flag)** | কোনো Silero / AudioWorklet / RMS VAD নেই; `isInterruption` প্যারাম পড়া হয় না; `bargeIn` শুধু JSONB সেটিং |
| অটো অর্ডার কনফার্মেশন বাংলা ভয়েস কল | **Missing** | শুধু রিস্ক-টেক্সট মেসেজ দেয়; `ai_call_schedules`-এ অটো-এনকিউ করে না |
| ভয়েস ক্লোনিং | **Partial / Mock fallback** | ElevenLabs কী না থাকলে নকল `owner_clone_*` আইডি ফেরত দেয় |
| Android Gateway + Voice Dispatcher | **Done (Real)** | Kotlin অ্যাপ, APK ও হার্টবিট তৈরি আছে; তবে `DeviceStatusBar`-এ হার্ডকোড LAN IP (B16) |
| Twilio Inbound Phone Call | **Stub** | শুধু প্লেসহোল্ডার `<Say>` TwiML |

### ৮. স্মার্ট ফলো-আপ, লিড CRM ও অফার ব্রডকাস্ট
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| স্মার্ট ফলো-আপ ইঞ্জিন | **Partial** | `pending_ai_actions`-এ সেভ হয়, কিন্তু **কোনো Cron নেই**; `"এখন লাগবে না"` অটো-স্টপ নেই |
| লিড পাইপলাইন (CRM) + "শুক্রবার ৫টায় কল" | **Partial** | ৫-কলাম Kanban আছে; ন্যাচারাল ডেট পার্সিং, কল-ড্র্যাগ, সার্ভার-রিপোর্ট নেই + B15 বাগ |
| ২৪-ঘণ্টা ব্রডকাস্ট ও লিমিটেড-টাইম অফার | **Mock / Simulation** | `broadcast/send` কোনো আসল মেসেজ পাঠায় না; `broadcast/ai-draft` কোনো LLM কল করে না |
| Automation Rules (Comment/Keyword/Abandoned) | **Stub** | CRUD API/UI আছে, কিন্তু **কোথাও এক্সিকিউট হয় না** |

### ৯. হিউম্যান কন্ট্রোল, AI সহকারী ও ক্রোম এক্সটেনশন
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| ডট (`.`) কন্ট্রোল (pause/resume) | **Partial / Buggy** | FB-তে ঠিক (`is_echo`), কিন্তু IG/WA/TG-তে কাস্টমার `.` দিলে AI বন্ধ হয় (S5); FB non-dot echo লগ করে না |
| মডারেটর Copilot (সারাংশ + প্রশ্ন + ড্রাফট) | **Broken (Security)** | UI/API আছে, কিন্তু **ক্রস-টেন্যান্ট IDOR (S1)** |
| Chrome Extension (Meta Business Suite) | **Missing** | রিপোতে নেই |

### ১০. অভিযোগ, সাপোর্ট টিকিট, রিটার্ন পোর্টাল ও স্প্যাম ফিল্টার
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| অভিযোগ/রাগী কাস্টমারে হ্যান্ডওভার | **Done (Basic)** | `classifyMessageUrgency` → `mode: "human"` + `escalate_human` লগ |
| সাপোর্ট টিকিট টেবিল/সিস্টেম (open/resolved/aging) | **Missing** | কোনো ডেডিকেটেড টেবিল বা পেজ নেই |
| সেলফ-সার্ভিস রিটার্ন ও এক্সচেঞ্জ পোর্টাল | **Missing** | নেই |
| ভেরিফায়েড ফটো রিভিউ ও লয়্যালটি পয়েন্ট | **Missing** | নেই |
| স্প্যাম ফিল্টার ও "Not a customer / AI বন্ধ" | **Partial / Buggy** | `paused` করে কিন্তু **তার আগে চার্জ কাটে ও রিপ্লাই পাঠায় (B10)**; কনট্যাক্ট-লেভেল টগল নেই |

### ১১. নলেজ বুক ও নো-কোড AI ট্রেইনিং
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| নলেজ বুক (CRUD + Link Scraper + FB Sync) | **Broken (Edit)** | Create/Delete/Scrape/Sync কাজ করে; **Edit `405` দেয় (B1)** |
| Agent Desk (সাধারণ ভাষায় নিয়ম → টেস্ট → অ্যাপ্রুভ → রোলব্যাক) | **Missing** | নেই (`automatic` পেজটি শুধু প্র্যাকটিস সিমুলেটর) |
| আন-অ্যানসারড প্রশ্নের তালিকা | **Missing** | নেই |

### ১২. অ্যানালিটিক্স, লাভ-ক্ষতির হিসাব ও মাল্টি-স্টোর SaaS
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| অ্যানালিটিক্স ড্যাশবোর্ড | **Partial** | ১০টি বেসিক DB কাউন্ট আছে; চার্ট, আজ-বনাম-গতকাল, AI% vs Human%, "To chase" নেই |
| Net Profit Tracker (COGS/ডেলিভারি/রিটার্ন লস/অ্যাড খরচ) | **Missing** | `costPrice`, `adSpend`, `netProfit` কিছু নেই |
| WhatsApp/Telegram ডেইলি বিজনেস ব্রিফিং | **Missing** | নেই |
| মাল্টি-স্টোর / এজেন্সি সুইচার | **Partial** | কুকি-ভিত্তিক ওয়ার্কস্পেস সুইচার কাজ করে; এজেন্সি রোলআপ ড্যাশবোর্ড নেই |
| B2B হোলসেল / রিসেলার প্যানেল | **Missing** | নেই |
| সার্ভিস বিজনেস / অ্যাপয়েন্টমেন্ট বুকিং মোড | **Missing** | নেই |
| ইন-অ্যাপ ফিচার রিকোয়েস্ট | **Missing** | নেই |

### ১৩. বিলিং, খরচ কমানোর আর্কিটেকচার ও অনবোর্ডিং
| ফিচার | স্ট্যাটাস | প্রমাণ / গ্যাপ |
|---|---|---|
| পে-অ্যাজ-ইউ-গো মিটারিং + স্বচ্ছ লেজার | **Done (Partial)** | `usage_ledger`, `workspace_wallets`, BYOK ছাড়, SSLCommerz সব রিয়েল; তবে **ভয়েস কল/মিনিট বিলিং যুক্ত হয়নি** |
| ২৪/৭ অ্যাডভান্সড AI প্রম্পট ক্যাশিং (`cache_control`) | **Partial** | শুধু ইন-মেমোরি JS `Map` (১০ মিনিট, serverless-এ শেয়ার হয় না); **Anthropic/OpenAI/Gemini Prompt Caching নেই** |
| প্র্যাকটিস মোড ও লাইভ টগল | **Done** | `app/(dashboard)/automatic/AutomaticClient.tsx` রিয়েল |

---

## ৫. প্রস্তাবিত টার্গেট আর্কিটেকচার

```mermaid
flowchart TD
    subgraph Channels["কাস্টমার চ্যানেল (Inbound / Outbound)"]
        FB["Messenger + Comments + Live"]
        IG["Instagram DM + Comments"]
        WA["WhatsApp Business"]
        TG["Telegram"]
        WEB["Website Widget + /p/slug + Voice"]
    end

    subgraph Edge["Next.js 16 App Router (Vercel)"]
        WH["Webhooks (HMAC Verify + Dedup + Debounce 2.5s)"]
        Q["Upstash QStash Queue + Vercel Cron Jobs"]
        API["API Routes (requireWorkspaceRole + Zod + withTenantContext)"]
        PUB["Public Storefront & Return Portal API (rate-limited, workspace-scoped)"]
    end

    subgraph AI["AI Sales & Cost-Control Layer"]
        CACHE["24/7 Prompt Caching (Anthropic cache_control / Gemini Context Cache / Redis L2)"]
        ROUTER["Model Router (verified IDs + STT + Vision + Full Catalog Embeddings)"]
        TOOLS["Unified Tool Executor (DB Price Truth + Audit Log + Approval Gate)"]
    end

    subgraph Voice["Real-Time Voice + VAD Pipeline"]
        VAD["Client AudioWorklet + Silero VAD (WASM) → Instant Barge-in Stop"]
        STREAM["Streaming STT (Deepgram/Groq) → Streaming LLM → Streaming TTS (ElevenLabs/Edge)"]
        AUTO_CALL["Outbound Order Confirm Queue (ai_call_schedules + Android/Twilio)"]
    end

    subgraph BD["Bangladesh Commerce Engine"]
        FRAUD["Fraud Checker Aggregator (Pathao + Steadfast + RedX + Internal DB + Redis 24h Cache)"]
        PAY["bKash/Nagad Payment & TrxID Verifier (SMS Accounting Link + Gateway Webhook)"]
        COURIER["Courier Router (Area Success Rate → Pathao / Steadfast / RedX)"]
        CAPI["Meta CAPI Dispatcher (idempotent Purchase on Confirm/Deliver)"]
    end

    subgraph DB["Supabase Postgres (51 → ~68 tables, 100% FORCE RLS)"]
        PG[("Transaction Pooler :6543 + pgvector")]
        CLD[("Cloudinary Media/Video/Return Photos")]
    end

    Channels --> WH
    WH --> Q --> API
    WEB --> PUB
    WEB --> VAD --> STREAM --> Voice
    API --> AI
    AI --> CACHE
    AI --> ROUTER
    AI --> TOOLS
    TOOLS --> BD
    TOOLS --> DB
    BD --> DB
    PUB --> CLD
    Q --> AUTO_CALL
```

### ৩টি বিশেষ আর্কিটেকচার সিদ্ধান্ত:
1. **Courier Fraud Checker Aggregator (`lib/courier/fraud-aggregator.ts`):**
   - প্রতিটি কুরিয়ার অ্যাডাপ্টার (`pathao.ts`, `steadfast.ts`, `redx.ts`) অভিন্ন ইন্টারফেস বাস্তবায়ন করবে।
   - একটি ফোন নম্বর সার্চ হলে প্যারালাল `Promise.allSettled` দিয়ে **লোকাল DB + Pathao/Steadfast/RedX API** চেক করে ২৪ ঘণ্টার জন্য `fraud_check_cache` টেবিলে সেভ রাখবে।
   - স্কোর সূত্র: মোট অর্ডার, সফল ডেলিভারি %, রিটার্ন/ক্যানসেল %, এবং সাম্প্রতিক ডুপ্লিকেট ভেলোসিটি মিলিয়ে `Safe (≥80%) / Medium (50–79%) / High (<50% বা ০ সফল + ২+ রিটার্ন)`।
   - High Risk হলে `createDirectOrder` স্বয়ংক্রিয়ভাবে অর্ডার `on_hold` করবে ও ডেলিভারি চার্জ অ্যাডভান্স পেমেন্ট রিকোয়েস্ট পাঠাবে।
2. **Real-Time VAD Voice Pipeline (`lib/voice/vad/`):**
   - ব্রাউজারে `@ricky0123/vad-web` (Silero WASM) বা `AudioWorklet` RMS এনার্জি থ্রেশহোল্ড: কাস্টমার কথা শুরু করলেই **<150ms-এ** চলমান TTS `Audio`/`speechSynthesis` থামিয়ে (`abortController.abort()`) নতুন স্ট্রিম চালু করবে।
   - `ai_calls` স্ট্যাটাস চেক + tool execution লুপ ঠিক করে অর্ডার কনফার্মেশন আউটবাউন্ড কল (`ai_call_schedules`) অটো-কিউ হবে।
3. **২৪/৭ AI Cost-Control ও ক্যাশিং (`lib/ai/cache-layer.ts`):**
   - L1: ইন-মেমোরি/Redis হট ক্যাশ (সিস্টেম প্রম্পট + ক্যাটালগ স্ন্যাপশট + ফ্রড স্কোর)।
   - L2: **Provider-Native Prompt Caching** — Anthropic `cache_control: { type: "ephemeral" }`, Gemini Cached Content, OpenAI automatic prefix caching (ফলে সিস্টেম প্রম্পট ও ক্যাটালগের ইনপুট খরচ ৫০–৯০% কমবে)।
   - L3: স্থায়ী কনভার্সেশন সামারি (`customer_profiles.memorySummary`) + ডায়নামিক ক্যাটালগ সার্চ (pgvector/trigram — `slice(0,14)` বাদ দিয়ে সঠিক ৫–৮টি প্রোডাক্ট পাঠানো)।
   - L4: `zero-token` ফাস্ট-পাথ (স্প্যাম/ধন্যবাদ/গ্রিটিং-এ কোনো LLM কল নয় এবং **কোনো চার্জও নয়**)।

---

## ৬. নতুন / আপডেট ডাটাবেস স্কিমা প্ল্যান (Supabase Postgres)

বিদ্যমান ৫১টি টেবিল ঠিক রেখে নিচের টেবিল ও কলামগুলো যোগ হবে (সকল নতুন টেবিলে বাধ্যতামূলকভাবে `workspace_id`, `ENABLE + FORCE ROW LEVEL SECURITY`, এবং পলিসি):

### বিদ্যমান টেবিলে পরিবর্তন (Alter)
- **`products`:** `cost_price_bdt`, `track_stock` (boolean default true), `low_stock_threshold`, `video_urls` (jsonb), `guide_video_url`, `bundle_rules` (jsonb), `embedding` (optional pgvector)
- **`orders`:** `customer_ip`, `customer_address_hash`, `risk_level`, `advance_required_bdt`, `advance_paid_bdt`, `payment_method`, `trx_id`, `sender_number`, `payment_screenshot_url`, `payment_verified_at`, `capi_purchase_sent_at`, `courier_city_id`, `courier_zone_id`, `courier_area_id`, `status` enum-এ **`flagged`** যোগ, `payment_status` enum-এ **`unpaid`** নিশ্চিত করা
- **`contacts`:** `customer_profile_id` (ক্রস-চ্যানেল লিংক), `gender_hint` (`male`/`female`/`unknown` — স্যার/ম্যাম), `is_not_customer` (boolean — AI বন্ধ), `last_inbound_at` (24h window চেকের জন্য)
- **`conversations`:** `resolved_at`, `assigned_to_user_id` index, `debounce_until`, `last_message_preview`
- **`messages`:** `external_message_id` **UNIQUE index** per `(workspace_id, channel_id, external_message_id)` (idempotency!), `reply_to_message_id` (quoted reply)

### নতুন টেবিলসমূহ (~১৬টি)
1. `customer_profiles` — ক্রস-চ্যানেল মাস্টার কাস্টমার প্রোফাইল (একই ফোন/ID-তে FB + IG + WA + TG + Web মেমোরি মার্জ)
2. `support_tickets` — অভিযোগ/রিটার্ন/এক্সচেঞ্জ টিকিট (`status`, `priority`, `assigned_to`, `opened_at`, `resolved_at`, `sla_due_at`)
3. `return_requests` — সেলফ-সার্ভিস রিটার্ন/এক্সচেঞ্জ রিকোয়েস্ট + Cloudinary ছবির URL
4. `product_reviews` — ভেরিফায়েড ফটো রিভিউ + অ্যাপ্রুভাল স্ট্যাটাস
5. `loyalty_ledger` — কাস্টমার পয়েন্ট/কুপন আর্ন ও রিডিম লগ
6. `fraud_check_cache` — ফোন নম্বর অনুযায়ী Pathao/Steadfast/RedX/Internal ফ্রড স্কোর ক্যাশ (২৪h TTL)
7. `courier_area_stats` — জেলা/থানা অনুযায়ী প্রতিটি কুরিয়ারের ডেলিভারি সাকসেস রেট
8. `suppliers` & `restock_alerts` — সাপ্লায়ার তালিকা ও লো-স্টক অ্যালার্ট/PO লিস্ট
9. `ad_spend_daily` — দৈনিক Facebook/TikTok অ্যাড খরচ (Net Profit Tracker-এর জন্য)
10. `agent_instruction_versions` — Agent Desk (নির্দেশনা → প্রিভিউ টেস্ট → অ্যাপ্রুভ → ১-ক্লিক রোলব্যাক)
11. `unanswered_questions` — AI যেসব প্রশ্নের উত্তর জানত না (count + "উত্তর শিখিয়ে দিন")
12. `live_commerce_sessions` — FB Live কমেন্ট-টু-অর্ডার সেশন ও প্রোডাক্ট কোড ম্যাপিং
13. `notifications` — টিম অ্যাসাইনমেন্ট, হাই-রিস্ক অর্ডার, টিকিট ও লো-স্টক ইন-অ্যাপ নোটিফিকেশন
14. `resellers` & `reseller_orders` — B2B রিসেলার লগইন, ক্যাটালগ এক্সেস ও কমিশন লেজার
15. `service_bookings` — সার্ভিস বিজনেস মোডের অ্যাপয়েন্টমেন্ট বুকিং, TrxID ও রিমাইন্ডার
16. `feature_requests` — ইন-অ্যাপ লিখে/ভয়েসে ফিচার রিকোয়েস্ট ও স্ট্যাটাস

---

## ৭. ধাপে ধাপে ডেভেলপমেন্ট রোডম্যাপ (Phase 1 → 2 → 3)

### Phase 1 — Security Fixes, Bug Squash & Core Commerce MVP (✅ Batch 1 সম্পন্ন — ২২ ডিসেম্বর ২০২৬)
**লক্ষ্য:** বিদ্যমান সব ভাঙা/অনিরাপদ ফিচার ঠিক করা যাতে বর্তমান সিস্টেম নির্ভরযোগ্যভাবে লাইভ ব্যবসা চালাতে পারে।
- [x] **সিকিউরিটি ফিক্স (S1–S11):** Copilot IDOR, `products` স্টক `workspaceId`, IG/WA/TG `.` takeover + IG `is_echo`, WebRTC rate-limit & active call check, TTS proxy `voiceId` lock, Tracking page `?ws=` + লম্বা `ORD-xxxxxxxx`, OAuth fallback secret অপসারণ, role/Zod validation (`copilot`, `snooze`, `mode`, `customer-profile`, `orders`, `orders/[id]/status`, `book-courier`, `fraud-check`)।
- [x] **Supabase RLS সম্পূর্ণ:** `db/migrations/manual/0008_complete_rls_policies.sql` লাইভ Supabase-এ রান ও ভেরিফাই করা হয়েছে — **৫১/৫১ টেবিলে RLS ON এবং `NO_POLICY=0`**। *(নোট: বাকি legacy bare-db রুটগুলোতে ধাপে ধাপে `withTenantContext` ও `FORCE RLS` যোগ করা বাকি।)*
- [x] **ভাঙা কোর ফ্লো ফিক্স:**
  - `/p/[slug]` পাবলিক চেকআউট → নতুন `/api/public/checkout` (rate-limited, DB-derived `workspaceId` & `unitPrice`, হাই-রিস্ক `on_hold`, স্টক আউট ব্লক, ইমেজ গ্যালারি)
  - `createDirectOrder`-এ DB `products.price`, **coupon double-discount ফিক্স**, `minOrderAmount`/`expiryDate`/`usageLimit`, atomic stock/coupon update, cancel/return-এ `restockOrderItems`
  - `PATCH /api/knowledge/items` (Edit `405` ফিক্স)
  - AI tool-call result handling (`track_order`, `apply_coupon`)
  - Website widget-এ Human মোড সম্মান + `GET /api/widget/chat` পোলিং API
  - `book-courier`-এ আসল `sendOutboundConversationMessage` + double-book প্রতিরোধ + `OrdersClient` হার্ডকোড `"steadfast"` ও `deliveryFee` ফিক্স + `flagged`/`ready_to_ship`/`returned` ও `paymentStatus` UI কন্ট্রোল
  - `PATCH/DELETE /api/orders/[id]` (অর্ডার এডিট + সফট-ক্যানসেল ও রিস্টক)
  - Spam মেসেজে চার্জ ও রিপ্লাই বন্ধ করা
  - Webhook `externalMessageId` dedup + WA `displayName` রক্ষা + `interactive` reply + resolved অটো-রিওপেন + FB OAuth কমেন্ট স্কোপ (`pages_read_engagement`, `pages_manage_engagement`)
  - Gemini অপ্রমাণিত model ID ক্লিনআপ ও `:` split ফিক্স + `Leads` update ও `admin/billing` atomic race ফিক্স + `DeviceStatusBar` হার্ডকোড LAN IP অপসারণ + `RedX` honest error
- [x] **নতুন Phase 1 মডিউল:**
  - **Fraud Checker UI** (`app/(dashboard)/orders/FraudCheckerCard.tsx` — ডুপ্লিকেট ২৪h সতর্কতাসহ; বাহ্যিক কুরিয়ার ফ্রড API Phase 2)
  - **Coupon CRUD API & UI** (`/api/coupons` + `CouponsManagerCard.tsx`)
  - **Cloudinary Signed Upload API** (`lib/media/cloudinary.ts` + `/api/media/upload`)
  - **Inbox Done/Reopen + Server-Side Search** (`GET /api/inbox/conversations?q=...` নাম/ফোন/অর্ডার/মেসেজ বডি সার্চ + `Done` বাটন ও ফিল্টার)
  - **Vercel Cron (`vercel.json` + `/api/cron/maintenance`):** Snooze wakeup, follow-up dispatch, multi-tenant Pathao+Steadfast courier sync *(দ্রষ্টব্য: Vercel-এ `CRON_SECRET` env var সেট করতে হবে)*।
- [ ] **Phase 1 থেকে পরবর্তী ফলো-আপ (deploy-এর আগে/পরে):** Git push & Vercel deploy (বর্তমান লোকাল পরিবর্তনগুলো এখনো GitHub/Vercel-এ পুশ করা হয়নি), `CRON_SECRET` ও Meta/Courier env var সেট, legacy রুটগুলোতে `withTenantContext` + `FORCE RLS`, এবং `widget/page.tsx` ফ্রন্টএন্ডে `GET /api/widget/chat` পোলিং কানেক্ট করা।

### Phase 2 — Multimodal, Real Voice VAD, Automation & Retention (✅ কোর মডিউল সম্পন্ন — ২২ ডিসেম্বর ২০২৬)
- [x] **Real-Time VAD Voice:** `lib/voice/vad.ts` (`EnergyVadDetector` — client AudioContext RMS VAD, <150ms barge-in) + `lib/voice/order-confirm-call.ts` (বাংলা অটো অর্ডার কনফার্মেশন কল কিউ `ai_call_schedules`) + ElevenLabs URL encoding ও timeout ফিক্স।
- [x] **RedX Integration + Fraud Cache + Area Best Courier:** `lib/courier/redx.ts` (honest OpenAPI client), `lib/courier/fraud-aggregator.ts` (24h `fraud_check_cache`), `lib/courier/area-router.ts` (এরিয়াভিত্তিক বেস্ট কুরিয়ার সাজেশন)।
- [x] **Cross-Channel Memory & Gender Hint:** `lib/ai/cross-channel-memory.ts` (`customer_profiles`, `স্যার`/`ম্যাম` hint helper)।
- [x] **Automation Executor:** `lib/automations/executor.ts` (`comment_keyword`/`message_keyword` রিয়েল ম্যাচিং)।
- [x] **Tickets, Returns, Reviews & Loyalty:** `/api/tickets`, `/api/returns`, `/api/reviews`, `/api/notifications`, এবং `/tickets` ড্যাশবোর্ড পেজ।
- [x] **Agent Desk:** `/api/agent-desk` (draft → approve → rollback + `unanswered_questions`) এবং `/agent-desk` ড্যাশবোর্ড পেজ।
- [x] **Phase 1 UI Polish:** `app/widget/page.tsx`-এ live 4s human-reply polling ও `isHuman` এরর বাবল ফিক্স; `OrdersClient`-এ Steadfast/Pathao বাটন ও `demoMode` সতর্কতা; TikTok/YouTube OAuth session চেক; `canned-replies`/`automations` role চেক।

### Phase 3 — Business Intelligence, Scale & Full SaaS (✅ কোর মডিউল সম্পন্ন — ২২ ডিসেম্বর ২০২৬)
- [x] **Net Profit Tracker:** `/api/profit` + `/profit` পেজ (`grossRevenue - cogs - deliveryCost - returnLoss - adSpendDaily`)।
- [x] **Daily Owner Briefing Cron:** `/api/cron/daily-briefing` (`CRON_SECRET` protected; connected Telegram চ্যানেলে অটো সামারি পাঠায়)।
- [x] **Suppliers & Low-Stock Restock PO:** `/api/suppliers` + `/suppliers` পেজ।
- [x] **B2B Reseller Panel:** `/api/resellers` + `/resellers` পেজ (কমিশন % ও পেমেন্ট ট্র্যাকিং)।
- [x] **Service Business Bookings Mode:** `/api/bookings` + `/bookings` পেজ (অ্যাপয়েন্টমেন্ট, TrxID ও স্ট্যাটাস)।
- [x] **In-App Feature Requests:** `/api/feature-requests` + `/feature-requests` পেজ (প্রস্তাব ও upvote)।
- [x] **Chrome Extension Starter Pack:** `extensions/meta-business-suite/` (`manifest.json` MV3, `popup.html`, `popup.js`)।
- [x] **Live Supabase Schema:** `db/schema.v4.ts` + `0009` + `0010` লাইভ Supabase-এ রান করা হয়েছে → **মোট ৬৮টি টেবিল**, `RLS_OFF=0`, `NO_POLICY=0`, **`conversations.snooze_until` যুক্ত**।

### এখনো বাকি থাকা বাহ্যিক/অপশনাল কাজ (সৎ তালিকা)
- Git commit/push ও Vercel deploy + `CRON_SECRET` / Meta / Courier / `SUPER_ADMIN_DOMAIN` env var আপডেট।
- External multi-courier **fraud history** endpoint (Pathao/Steadfast/RedX আলাদা merchant credential ছাড়া লাইভ টেস্ট করা সম্ভব নয়)।
- Twilio bidirectional media stream WebSocket সার্ভার ও WhatsApp Cloud API **broadcast** template approval।
- Anthropic/Gemini native `cache_control` provider header ও full `pgvector` embedding search (`slice(0,14)` সম্পূর্ণ অপসারণ)।
- `OrdersClient` inline edit modal (`PATCH /api/orders/[id]` API রেডি), Pathao dynamic city/zone dropdown, এবং Chrome Extension Chrome Web Store publish।

---

## ৮. ভেরিফিকেশন চেকলিস্ট (প্রতিটি ফেজ শেষে বাধ্যতামূলক)

1. `npx tsc --noEmit` — ০ এরর
2. `npm run lint` — ০ এরর
3. `npm run build` — সফল প্রোডাকশন বিল্ড
4. নতুন DB টেবিল/পলিসির জন্য নতুন migration ফাইল + লাইভ Supabase-এ `RLS_ON` ও `policy_count >= 1` যাচাই
5. ক্রস-টেন্যান্ট ও auth টেস্ট (অন্য `workspaceId` দিলে `403`/`404`)
6. বাংলা ও ইংরেজি UI, Light ও Dark মোড, এবং মোবাইল প্রস্থে যাচাই
7. যা বাস্তবে চালানো/যাচাই করা যায়নি তা রিপোর্টে স্পষ্টভাবে উল্লেখ করা।
