export interface ConnectLink {
  label: string;
  href: string;
  external?: boolean;
  style?: "primary" | "secondary";
}

export interface ConnectGuide {
  key: string;
  titleBn: string;
  summaryBn: string;
  stepsBn: string[];
  links: ConnectLink[];
}

/**
 * Single source of truth for direct 1-click connect links and step-by-step
 * Bengali instructions. Used by the AI Command Agent (`get_connect_guide`)
 * AND by the `/command-agent` Video API setup cards so links never drift.
 */
export const CONNECT_GUIDES: Record<string, ConnectGuide> = {
  youtube: {
    key: "youtube",
    titleBn: "YouTube Data API v3 কানেক্ট গাইড",
    summaryBn: "১-ক্লিকে Google অ্যাকাউন্ট দিয়ে লগইন করে Continue/Allow চাপলেই YouTube চ্যানেল কানেক্ট হয়ে যাবে।",
    stepsBn: [
      "১. নিচের '১-ক্লিকে YouTube কানেক্ট করুন' বাটনে ক্লিক করুন।",
      "২. আপনার Google/YouTube অ্যাকাউন্ট বেছে নিন এবং Continue / Allow বাটনে ক্লিক করুন।",
      "৩. অনুমতি দেওয়া হলে অটোমেটিক্যালি আপনার ড্যাশবোর্ডে ফিরে আসবে এবং চ্যানেলটি 'সংযুক্ত' দেখাবে।",
      "৪. (যদি .env-এ GOOGLE_CLIENT_ID এখনো সেট না থাকে) নিচের Google Cloud লিংকে গিয়ে YouTube Data API v3 চালু করুন ও OAuth Client বানান, অথবা সরাসরি 'ভিডিও API' ট্যাবে Access Token পেস্ট করুন।",
    ],
    links: [
      { label: "▶️ ১-ক্লিকে YouTube কানেক্ট করুন", href: "/api/auth/oauth/youtube/start", style: "primary" },
      { label: "🎬 ভিডিও API পেজে যান", href: "/command-agent?tab=video", style: "secondary" },
      { label: "Google Cloud: YouTube Data API v3", href: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", external: true, style: "secondary" },
      { label: "Google OAuth Credentials", href: "https://console.cloud.google.com/apis/credentials", external: true, style: "secondary" },
    ],
  },
  facebook: {
    key: "facebook",
    titleBn: "Facebook পেজ ও ভিডিও API কানেক্ট গাইড",
    summaryBn: "১-ক্লিকে Facebook দিয়ে লগইন করে Continue চাপলেই আপনার পেজ ও Instagram অ্যাকাউন্ট কানেক্ট হয়ে যাবে।",
    stepsBn: [
      "১. নিচের '১-ক্লিকে Facebook কানেক্ট করুন (ভিডিওসহ)' বাটনে ক্লিক করুন।",
      "২. Facebook লগইন করে আপনার পেজটি টিক দিন এবং Continue / Accept চাপুন।",
      "৩. কাজ শেষ হলে অটোমেটিক্যালি ড্যাশবোর্ডে ফিরে আসবে — এরপর চ্যাট থেকেই ভিডিও পোস্ট ও মেসেজ রিপ্লাই হবে।",
      "৪. (ম্যানুয়াল টোকেন দিতে চাইলে) নিচের Channels বা ভিডিও API পেজে Page ID ও Page Access Token পেস্ট করুন।",
    ],
    links: [
      { label: "📘 ১-ক্লিকে Facebook কানেক্ট করুন (ভিডিওসহ)", href: "/api/auth/oauth/facebook/start?video=1", style: "primary" },
      { label: "💬 মেসেঞ্জার Channels পেজ", href: "/channels", style: "secondary" },
      { label: "🎬 ভিডিও API পেজে যান", href: "/command-agent?tab=video", style: "secondary" },
      { label: "Meta Developers Portal", href: "https://developers.facebook.com/apps/", external: true, style: "secondary" },
    ],
  },
  instagram: {
    key: "instagram",
    titleBn: "Instagram Business কানেক্ট গাইড",
    summaryBn: "আপনার Instagram Business অ্যাকাউন্ট Facebook পেজের সাথে লিংক করা থাকলে ১-ক্লিকেই কানেক্ট হয়ে যাবে।",
    stepsBn: [
      "১. নিশ্চিত করুন আপনার Instagram Business অ্যাকাউন্টটি একটি Facebook পেজের সাথে যুক্ত আছে।",
      "২. নিচের '১-ক্লিকে Facebook & Instagram কানেক্ট' বাটনে ক্লিক করুন।",
      "৩. Continue চাপলেই Facebook পেজের সাথে Linked Instagram অ্যাকাউন্টও অটোমেটিক্যালি কানেক্ট হয়ে যাবে।",
    ],
    links: [
      { label: "📷 ১-ক্লিকে Instagram কানেক্ট করুন", href: "/api/auth/oauth/facebook/start", style: "primary" },
      { label: "🔗 Channels পেজ খুলুন", href: "/channels", style: "secondary" },
      { label: "Meta Developers Portal", href: "https://developers.facebook.com/apps/", external: true, style: "secondary" },
    ],
  },
  whatsapp: {
    key: "whatsapp",
    titleBn: "WhatsApp Business Cloud API কানেক্ট গাইড",
    summaryBn: "Meta Business থেকে Phone Number ID ও Cloud API Access Token নিয়ে এক মিনিটেই কানেক্ট করুন।",
    stepsBn: [
      "১. নিচের Meta Developers লিংকে গিয়ে আপনার অ্যাপ → WhatsApp → API Setup খুলুন।",
      "২. সেখান থেকে 'Phone Number ID' এবং 'Access Token' কপি করুন।",
      "৩. এরপর নিচের 'ভিডিও API পেজ' বা 'Channels পেজ'-এ গিয়ে Phone Number ID, Access Token ও ডিফল্ট প্রাপক নম্বর সেভ করুন।",
    ],
    links: [
      { label: "🟢 ভিডিও API পেজে WhatsApp যুক্ত করুন", href: "/command-agent?tab=video", style: "primary" },
      { label: "🔗 Channels পেজে যান", href: "/channels", style: "secondary" },
      { label: "Meta WhatsApp API Setup", href: "https://developers.facebook.com/apps/", external: true, style: "secondary" },
    ],
  },
  tiktok: {
    key: "tiktok",
    titleBn: "TikTok Content Posting API v2 কানেক্ট গাইড",
    summaryBn: "১-ক্লিকে TikTok অ্যাকাউন্টে লগইন করে Authorize চাপলেই ভিডিও আপলোড API কানেক্ট হয়ে যাবে।",
    stepsBn: [
      "১. নিচের '১-ক্লিকে TikTok কানেক্ট করুন' বাটনে ক্লিক করুন।",
      "২. TikTok অ্যাকাউন্টে লগইন করে video.upload ও video.publish অনুমতি দিয়ে Continue চাপুন।",
      "৩. অটোমেটিক্যালি ফিরে এলে ভিডিও আপলোড করার জন্য প্রস্তুত হবে (নতুন/Sandbox অ্যাপে ডিফল্ট প্রাইভেসি SELF_ONLY রাখা নিরাপদ)।",
    ],
    links: [
      { label: "🎵 ১-ক্লিকে TikTok কানেক্ট করুন", href: "/api/auth/oauth/tiktok/start", style: "primary" },
      { label: "🎬 ভিডিও API পেজে যান", href: "/command-agent?tab=video", style: "secondary" },
      { label: "TikTok for Developers", href: "https://developers.tiktok.com/apps/", external: true, style: "secondary" },
    ],
  },
  telegram: {
    key: "telegram",
    titleBn: "Telegram Bot কানেক্ট গাইড",
    summaryBn: "@BotFather থেকে একটি Bot Token এনে Channels পেজে বসালেই Webhook স্বয়ংক্রিয়ভাবে সেট হয়ে যাবে।",
    stepsBn: [
      "১. Telegram-এ @BotFather খুলুন এবং /newbot লিখে নতুন বট তৈরি করুন।",
      "২. BotFather যে API Token দেবে সেটি কপি করুন।",
      "৩. নিচের Channels পেজে গিয়ে Telegram সেকশনে টোকেনটি পেস্ট করে সেভ করুন।",
    ],
    links: [
      { label: "✈️ Channels পেজে Telegram যুক্ত করুন", href: "/channels", style: "primary" },
      { label: "Telegram @BotFather খুলুন", href: "https://t.me/BotFather", external: true, style: "secondary" },
    ],
  },
  ai_provider: {
    key: "ai_provider",
    titleBn: "একক AI API Key সেটআপ (সব এজেন্টের জন্য ১টি কী)",
    summaryBn: "পুরো সিস্টেমের সব AI এজেন্ট (কমান্ড এজেন্ট, সফটওয়্যার বিল্ডার, ইনবক্স বট, ভয়েস কল) Settings-এ দেওয়া মাত্র ১টি AI API Key দিয়েই চলে!",
    stepsBn: [
      "১. নিচের Google AI Studio (ফ্রি টিয়ার আছে), OpenAI, Anthropic বা Groq লিংকে গিয়ে ১টি API Key তৈরি করুন।",
      "২. এরপর 'Settings → AI Provider' পেজে গিয়ে Key-টি পেস্ট করে সেভ করুন (অটোমেটিক প্রোভাইডার শনাক্ত হবে)।",
      "৩. ব্যস! এই ১টি কী-ই আপনার সব এজেন্ট, চ্যাট, সফটওয়্যার তৈরি ও অটোমেশন চালাবে।",
    ],
    links: [
      { label: "🔑 Settings → AI API Key পেজ", href: "/settings", style: "primary" },
      { label: "Google AI Studio (Gemini Key)", href: "https://aistudio.google.com/app/apikey", external: true, style: "secondary" },
      { label: "Groq Console (ফ্রি/দ্রুত)", href: "https://console.groq.com/keys", external: true, style: "secondary" },
      { label: "OpenAI API Keys", href: "https://platform.openai.com/api-keys", external: true, style: "secondary" },
    ],
  },
  website_chat: {
    key: "website_chat",
    titleBn: "ওয়েবসাইট লাইভ চ্যাট উইজেট কানেক্ট গাইড",
    summaryBn: "১ লাইনের স্ক্রিপ্ট কপি করে আপনার যেকোনো ওয়েবসাইটে বসালেই লাইভ চ্যাট ও AI কল চালু হবে।",
    stepsBn: [
      "১. নিচের Channels পেজে গিয়ে 'Website Embed Code' কপি করুন।",
      "২. আপনার ওয়েবসাইটের </body> ট্যাগের আগে কোডটি পেস্ট করুন।",
      "৩. সাথে সাথেই আপনার ওয়েবসাইটে AI চ্যাট ও ভয়েস উইজেট চালু হয়ে যাবে।",
    ],
    links: [
      { label: "🌐 Channels পেজে Embed Code দেখুন", href: "/channels", style: "primary" },
      { label: "ড্যাশবোর্ডে যান", href: "/dashboard", style: "secondary" },
    ],
  },
  voice_calling: {
    key: "voice_calling",
    titleBn: "AI ভয়েস কলিং কানেক্ট গাইড",
    summaryBn: "ব্রাউজারে ফ্রি টেস্ট কল, অথবা ফোন নম্বর/Android Gateway দিয়ে স্বয়ংক্রিয় কল চালু করুন।",
    stepsBn: [
      "১. ব্রাউজারে ফ্রি টেস্ট করতে নিচের 'ভয়েস কলিং' পেজ খুলুন এবং টেস্ট কল বাটনে ক্লিক করুন।",
      "২. আসল ফোন নম্বর যুক্ত করতে 'ফোন নম্বর' পেজে Twilio তথ্য দিন।",
      "৩. Android সিম কলিং ব্যবহার করতে ভয়েস পেজ থেকে Android Gateway APK ডাউনলোড ও পেয়ার করুন।",
    ],
    links: [
      { label: "🎙️ ভয়েস কলিং পেজ", href: "/voice", style: "primary" },
      { label: "📞 ফোন নম্বর সেটআপ", href: "/phone-numbers", style: "secondary" },
    ],
  },
  connected_apps: {
    key: "connected_apps",
    titleBn: "নিজস্ব সফটওয়্যার / REST API কানেক্ট গাইড",
    summaryBn: "যেকোনো ই-কমার্স, ERP বা নিজস্ব API এখানে যুক্ত করলে AI এজেন্ট সেখান থেকে লাইভ তথ্য আনতে পারবে।",
    stepsBn: [
      "১. নিচের 'সংযুক্ত অ্যাপস' পেজে যান।",
      "২. আপনার API Base URL ও API Key দিন — সিস্টেম নিজেই রিয়েল কানেকশন টেস্ট করবে।",
      "৩. কানেক্ট হলে এজেন্ট চ্যাট থেকেই প্রোডাক্ট/অর্ডার/তথ্য চেক করতে পারবে।",
    ],
    links: [
      { label: "🧩 সংযুক্ত অ্যাপস পেজ", href: "/connected-apps", style: "primary" },
    ],
  },
};

export function findConnectGuide(query: string): ConnectGuide[] {
  const q = query.toLowerCase();
  if (q === "all" || /সব|all|list/.test(q)) {
    return Object.values(CONNECT_GUIDES);
  }
  const matches: ConnectGuide[] = [];
  const rules: Array<[string, RegExp]> = [
    ["youtube", /youtube|ইউটিউব|yt|google/i],
    ["facebook", /facebook|ফেসবুক|fb|page|পেজ|messenger|মেসেঞ্জার/i],
    ["instagram", /instagram|ইনস্টাগ্রাম|ig/i],
    ["whatsapp", /whatsapp|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|wa/i],
    ["tiktok", /tiktok|টিকটক|tt/i],
    ["telegram", /telegram|টেলিগ্রাম|bot/i],
    ["ai_provider", /api\s*key|ai\s*key|gemini|openai|claude|groq|settings|সেটিংস|কী|কি/i],
    ["website_chat", /website|ওয়েবসাইট|widget|উইজেট|embed/i],
    ["voice_calling", /voice|ভয়েস|call|কল|twilio|android|ফোন/i],
    ["connected_apps", /app|অ্যাপ|ecommerce|erp|rest|api/i],
  ];
  for (const [key, rx] of rules) {
    if (rx.test(q) && CONNECT_GUIDES[key]) {
      matches.push(CONNECT_GUIDES[key]);
    }
  }
  return matches.length > 0 ? matches : [CONNECT_GUIDES.youtube, CONNECT_GUIDES.facebook, CONNECT_GUIDES.whatsapp, CONNECT_GUIDES.tiktok];
}
