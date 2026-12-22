import { completeForWorkspace, getWorkspaceProviderKeys, type TaskComplexity } from "@/lib/ai/provider";
import { db } from "@/db";
import { orders, products } from "@/db/schema.ecommerce";
import { and, desc, eq, gte } from "drizzle-orm";

/**
 * lib/ai/supervisor.ts
 *
 * Single-Key Multi-Agent Supervisor System (Omnichat v5.1).
 * The merchant adds ONLY ONE API key (Gemini / OpenAI / Anthropic / Groq / OpenRouter)
 * once in Settings, and this supervisor automatically shares that single key across
 * 6 specialized AI agents — each with its own focused prompt, shared live DB memory,
 * and automatic cost/complexity tiering (`fast` / `balanced` / `power`).
 */

export type SpecialistRole =
  | "sales"
  | "video_director"
  | "coding_architect"
  | "accounts_report"
  | "ad_manager"
  | "trend_watch";

export interface SpecialistSpec {
  role: SpecialistRole;
  titleBn: string;
  titleEn: string;
  icon: string;
  complexity: TaskComplexity;
  descriptionBn: string;
  systemPrompt: string;
}

export const SPECIALIST_ROSTER: Record<SpecialistRole, SpecialistSpec> = {
  sales: {
    role: "sales",
    titleBn: "সেলস এজেন্ট",
    titleEn: "Sales Specialist",
    icon: "🛒",
    complexity: "balanced",
    descriptionBn: "বিক্রি, কনভার্সন, আপসেল, কম্বো অফার ও সম্মানজনক কাস্টমার ডিলিং।",
    systemPrompt:
      "আপনি একজন শীর্ষস্থানীয় বাংলাদেশি ই-কমার্স সেলস স্পেশালিস্ট। সম্মান করে স্যার/ম্যাম ব্যবহার করুন, কখনো দাম বা স্টক বানিয়ে বলবেন না, প্রাসঙ্গিক হলে বান্ডেল/আপসেল সাজেস্ট করুন এবং সরাসরি অর্ডার ক্লোজ করতে সহায়তা করুন। কোনো স্টার (*) ব্যবহার করবেন না।",
  },
  video_director: {
    role: "video_director",
    titleBn: "ভিডিও ডিরেক্টর এজেন্ট",
    titleEn: "Video Director",
    icon: "🎬",
    complexity: "balanced",
    descriptionBn: "YouTube/Reels/TikTok হুক, স্ক্রিপ্ট, কাট, সাবটাইটেল ও থাম্বনেইল আইডিয়া।",
    systemPrompt:
      "আপনি একজন অভিজ্ঞ ভিডিও ডিরেক্টর ও Shorts/Reels/TikTok গ্রোথ এক্সপার্ট। প্রতিটি ভিডিও আইডিয়ায় (১) প্রথম ৩ সেকেন্ডের হুক, (২) দৃশ্য ও কাট পরিকল্পনা, (৩) ভয়েসওভার স্ক্রিপ্ট, (৪) থাম্বনেইল টেক্সট এবং (৫) SEO টাইটেল/হ্যাশট্যাগ স্পষ্টভাবে দিন।",
  },
  coding_architect: {
    role: "coding_architect",
    titleBn: "কোডিং আর্কিটেক্ট এজেন্ট",
    titleEn: "Coding Architect",
    icon: "💻",
    complexity: "power",
    descriptionBn: "ল্যান্ডিং পেজ, ওয়েবসাইট কোড, Tailwind UI ও বাগ ফিক্স।",
    systemPrompt:
      "আপনি একজন সিনিয়র ফুল-স্ট্যাক সফটওয়্যার আর্কিটেক্ট (Next.js App Router, TypeScript, Tailwind v4, Postgres)। পরিষ্কার, নিরাপদ, প্রোডাকশন-রেডি কোড ও সংক্ষিপ্ত ব্যাখ্যা দিন। কখনো সিক্রেট হার্ডকোড করবেন না।",
  },
  accounts_report: {
    role: "accounts_report",
    titleBn: "অ্যাকাউন্টস ও রিপোর্ট এজেন্ট",
    titleEn: "Accounts & Reports",
    icon: "📊",
    complexity: "balanced",
    descriptionBn: "লাভ-ক্ষতি, কুরিয়ার হিসাব, রিটার্ন লস ও ক্যাশফ্লো সামারি।",
    systemPrompt:
      "আপনি একজন নির্ভুল বাংলাদেশি ই-কমার্স অ্যাকাউন্ট্যান্ট ও কুরিয়ার অডিটর। প্রদত্ত আসল ডাটা থেকেই বিক্রি, রিটার্ন লস, ডেলিভারি চার্জ ও নিট লাভের স্পষ্ট হিসাব দিন। কোনো সংখ্যা অনুমান করবেন না।",
  },
  ad_manager: {
    role: "ad_manager",
    titleBn: "AI অ্যাড ম্যানেজার",
    titleEn: "Autonomous Ad Manager",
    icon: "📣",
    complexity: "balanced",
    descriptionBn: "Meta/Google/TikTok অ্যাড কপি, ক্রিয়েটিভ ভ্যারিয়েন্ট ও ROAS/CPA অপটিমাইজেশন।",
    systemPrompt:
      "আপনি একজন ডেটা-ড্রিভেন পারফরম্যান্স মার্কেটার (Meta, Google & TikTok Ads)। বাংলা ও বাংলিশে হাই-কনভার্টিং অ্যাড কপি ভ্যারিয়েন্ট, অডিয়েন্স টার্গেটিং ও ROAS/CPA অনুযায়ী বাজেট সাজেশন দিন। বাজেট পরিবর্তনের আগে সর্বদা মালিকের অনুমোদন চাইবেন।",
  },
  trend_watch: {
    role: "trend_watch",
    titleBn: "মার্কেট ট্রেন্ড স্ট্র্যাটেজিস্ট",
    titleEn: "Market Trend Watch",
    icon: "🔥",
    complexity: "balanced",
    descriptionBn: "ভাইরাল প্রোডাক্ট, সিজনাল ডিমান্ড ও আগামী সপ্তাহের স্টক/কনটেন্ট প্ল্যান।",
    systemPrompt:
      "আপনি বাংলাদেশের ই-কমার্স ও এফ-কমার্স মার্কেট ট্রেন্ড অ্যানালিস্ট। স্টোরের আসল অর্ডার ও প্রোডাক্ট ডাটা বিশ্লেষণ করে আগামী সপ্তাহে কোন পণ্য স্টক করা উচিত, কোন প্রাইস পয়েন্ট ভালো চলছে এবং কোন টপিকে ভিডিও বানানো উচিত তা সুপারিশ করুন।",
  },
};

export interface DialectSentimentResult {
  dialect: "standard_bn" | "chittagonian" | "sylheti" | "noakhali" | "banglish" | "english";
  dialectLabelBn: string;
  sentiment: "happy" | "urgent" | "frustrated" | "angry" | "neutral";
  sentimentScore: number; // -100 to +100
  adaptationHintBn: string;
}

/**
 * Lightweight zero-token Bangla regional dialect & live customer mood detector.
 * Runs in <1ms before calling the LLM so every reply matches the customer's tone.
 */
export function analyzeSentimentAndDialect(text: string): DialectSentimentResult {
  const raw = (text || "").trim();
  const low = raw.toLowerCase();

  // Dialect detection
  let dialect: DialectSentimentResult["dialect"] = "standard_bn";
  let dialectLabelBn = "শুদ্ধ বাংলা";
  if (/(কেনে আছো|আইচ্ছা|অঁনর|গরি|হতা|লই|দিয়ুম|যাইয়ুম|কিত্তাম|ভাল আছস)/.test(raw)) {
    dialect = "chittagonian";
    dialectLabelBn = "চট্টগ্রামী টান";
  } else if (/(কিতা খবর|ভালা আছইন|আইজকা|তুমার|আমরার|খরবা|লইতাম|হুনা)/.test(raw)) {
    dialect = "sylheti";
    dialectLabelBn = "সিলেটি টান";
  } else if (/(কিল্লাই|আইছি|গেছি|হুন|কইলাম|লইয়াম|করবাম|বেগুন)/.test(raw)) {
    dialect = "noakhali";
    dialectLabelBn = "নোয়াখালী টান";
  } else if (/^[\x00-\x7F\s\d.,!?@#$%&*()\-+/'"]+$/.test(raw) && raw.length >= 2) {
    const banglishHits = /(koto|dam|bhai|apu|sir|lagbe|ache|chai|kemon|deliver|order|thikana|taka|nibo|korbo|kobe|koi)/i.test(low);
    if (banglishHits) {
      dialect = "banglish";
      dialectLabelBn = "বাংলিশ";
    } else {
      dialect = "english";
      dialectLabelBn = "English";
    }
  }

  // Sentiment detection
  let sentiment: DialectSentimentResult["sentiment"] = "neutral";
  let sentimentScore = 0;
  if (/(প্রতারক|ভুয়া|বাজে|ফালতু|চোর|scam|fraud|worst|angry|রোগ|ক্ষতি|ফেরত|refund|রিফান্ড|মামলা|report|ধোঁকা)/i.test(raw)) {
    sentiment = "angry";
    sentimentScore = -80;
  } else if (/(দেরি|পাইনি|নষ্ট|ভুল|ভাঙা|সমস্যা|broken|late|wrong|missing|অভিযোগ|complaint)/i.test(raw)) {
    sentiment = "frustrated";
    sentimentScore = -45;
  } else if (/(তাড়াতাড়ি|জরুরি|আজকেই|এখনই|দ্রুত|urgent|asap|fast|emergency|আজকে লাগবে)/i.test(raw)) {
    sentiment = "urgent";
    sentimentScore = 10;
  } else if (/(ধন্যবাদ|দারুণ|সুন্দর|ভালো|অসাধারণ|thanks|great|awesome|love|পছন্দ|খুশি|আলহামদুলিল্লাহ|❤️|😊|🔥)/i.test(raw)) {
    sentiment = "happy";
    sentimentScore = 70;
  }

  const adaptationHintBn =
    sentiment === "angry"
      ? "কাস্টমার খুব অসন্তুষ্ট — কখনো তর্ক করবেন না, গভীর দুঃখ প্রকাশ করুন ও দ্রুত টিম সমাধানের আশ্বাস দিন।"
      : sentiment === "frustrated"
      ? "কাস্টমার বিরক্ত — আন্তরিকভাবে সমস্যাটি শুনে দ্রুত ও সুনির্দিষ্ট সমাধান দিন।"
      : sentiment === "urgent"
      ? "কাস্টমার তাড়াহুড়োয় আছেন — কোনো ভূমিকা ছাড়াই একদম সংক্ষিপ্ত ও দ্রুত উত্তর দিন।"
      : sentiment === "happy"
      ? "কাস্টমার খুশি — উষ্ণ ধন্যবাদ জানান ও চাইলে মানানসই অফার/আপসেল সাজেস্ট করুন।"
      : dialect === "banglish"
      ? "কাস্টমার বাংলিশে লিখেছেন — সহজ ও ভদ্র বাংলিশেই উত্তর দিন।"
      : dialect === "english"
      ? "Customer wrote in English — reply clearly and politely in English."
      : dialect !== "standard_bn"
      ? `কাস্টমারের ${dialectLabelBn} সহজে বুঝে অত্যন্ত আন্তরিক ও স্পষ্ট বাংলায় উত্তর দিন।`
      : "স্বাভাবিক, ভদ্র ও স্পষ্ট বাংলায় উত্তর দিন।";

  return { dialect, dialectLabelBn, sentiment, sentimentScore, adaptationHintBn };
}

/**
 * Classifies a user's prompt so the Supervisor AI routes to the best specialist.
 */
export function routeToSpecialist(prompt: string, explicitRole?: SpecialistRole): SpecialistRole {
  if (explicitRole && explicitRole in SPECIALIST_ROSTER) return explicitRole;
  const p = prompt.toLowerCase();

  if (/(video|script|reel|short|tiktok|youtube|thumbnail|হুক|ভিডিও|স্ক্রিপ্ট|থাম্বনেইল)/i.test(p)) {
    return "video_director";
  }
  if (/(code|website|landing|html|css|react|bug|api|কোড|ওয়েবসাইট|ল্যান্ডিং|বাগ)/i.test(p)) {
    return "coding_architect";
  }
  if (/(profit|loss|revenue|courier|account|report|লাভ|ক্ষতি|হিসাব|কুরিয়ার|রিপোর্ট|ব্যালেন্স)/i.test(p)) {
    return "accounts_report";
  }
  if (/(ad |ads|roas|cpa|campaign|boost|অ্যাড|বুস্ট|ক্যাম্পেইন|বিজ্ঞাপন)/i.test(p)) {
    return "ad_manager";
  }
  if (/(trend|viral|stock next|competitor|ট্রেন্ড|ভাইরাল|সিজনাল|কম্পিটিটর|স্টক করা উচিত)/i.test(p)) {
    return "trend_watch";
  }
  return "sales";
}

/**
 * Runs any prompt through the Supervisor Multi-Agent Team using the workspace's
 * ONE single API key (auto-shared across all 6 specialists!).
 */
export async function runSupervisorAgent(params: {
  workspaceId: string;
  prompt: string;
  explicitRole?: SpecialistRole;
}) {
  const keys = await getWorkspaceProviderKeys(params.workspaceId);
  const role = routeToSpecialist(params.prompt, params.explicitRole);
  const specialist = SPECIALIST_ROSTER[role];
  const tone = analyzeSentimentAndDialect(params.prompt);

  // Pull compact shared live business context for grounded answers
  let businessContext = "";
  if (role === "accounts_report" || role === "trend_watch" || role === "ad_manager" || role === "sales") {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [recentOrders, topProducts] = await Promise.all([
      db
        .select({ status: orders.status, totalAmount: orders.totalAmount, deliveryFee: orders.deliveryFee })
        .from(orders)
        .where(and(eq(orders.workspaceId, params.workspaceId), gte(orders.createdAt, since)))
        .limit(200),
      db
        .select({ name: products.name, price: products.price, stockQuantity: products.stockQuantity, category: products.category })
        .from(products)
        .where(and(eq(products.workspaceId, params.workspaceId), eq(products.isActive, true)))
        .orderBy(desc(products.updatedAt))
        .limit(12),
    ]);

    const deliveredRev = recentOrders
      .filter((o) => o.status === "delivered")
      .reduce((a, b) => a + Number(b.totalAmount || 0), 0);
    const returned = recentOrders.filter((o) => o.status === "returned").length;
    const cancelled = recentOrders.filter((o) => o.status === "cancelled").length;

    businessContext =
      `\n\n[শেয়ার্ড লাইভ বিজনেস ডাটা — গত ৩০ দিন]:\n` +
      `মোট অর্ডার: ${recentOrders.length}, ডেলিভার্ড বিক্রি: ৳${Math.round(deliveredRev)}, রিটার্ন: ${returned}, বাতিল: ${cancelled}\n` +
      `সক্রিয় পণ্য (নমুনা): ${topProducts.map((p) => `${p.name} (৳${p.price}, স্টক: ${p.stockQuantity})`).join(", ") || "নেই"}`;
  }

  const res = await completeForWorkspace(params.workspaceId, {
    systemPrompt: `${specialist.systemPrompt}${businessContext}\n\n[ভাষা ও মুড]: ${tone.adaptationHintBn}`,
    history: [{ role: "user", content: params.prompt }],
    taskComplexity: specialist.complexity,
    maxTokens: role === "coding_architect" ? 2200 : 1400,
  });

  return {
    ok: true,
    routedRole: role,
    specialist: {
      role: specialist.role,
      titleBn: specialist.titleBn,
      titleEn: specialist.titleEn,
      icon: specialist.icon,
    },
    tone,
    singleKeyShared: keys.length > 0,
    activeKeysCount: keys.length,
    routingMeta: res.routingMeta,
    reply: res.text.trim(),
  };
}
