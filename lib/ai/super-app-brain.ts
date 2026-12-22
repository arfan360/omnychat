import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema.ecommerce";
import { completeForWorkspace } from "@/lib/ai/provider";

/**
 * Shared Modular Super-App AI Brain (`lib/ai/super-app-brain.ts`).
 * Powers Creator Video Studio SEO/Script generation & Prompt-to-Website landing
 * page code generation using the workspace's own configured AI keys & real DB catalog.
 */

export async function generateCreatorVideoPackage(params: {
  workspaceId: string;
  topic: string;
  platform: "youtube" | "facebook" | "tiktok";
  language?: "bn" | "en" | "banglish";
}) {
  const langLabel = params.language === "en" ? "English" : params.language === "banglish" ? "Banglish" : "বাংলা";
  const prompt =
    `আপনি একজন সেরা ${params.platform.toUpperCase()} SEO ও ভিডিও স্ক্রিপ্ট এক্সপার্ট।\n` +
    `টপিক: ${params.topic}\nভাষা: ${langLabel}\n\n` +
    `নিচের JSON ফরম্যাটে উত্তর দিন (অন্য কোনো টেক্সট নয়):\n` +
    `{\n` +
    `  "title": "আকর্ষণীয় SEO টাইটেল (৭০ অক্ষরের মধ্যে)",\n` +
    `  "description": "সম্পূর্ণ SEO ডিসক্রিপশন ও CTA",\n` +
    `  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],\n` +
    `  "hashtags": ["#tag1", "#tag2", "#tag3"],\n` +
    `  "shortScript9x16": "৩0-৪৫ সেকেন্ডের Shorts/Reels/TikTok হুকসহ স্ক্রিপ্ট"\n` +
    `}`;

  const res = await completeForWorkspace(params.workspaceId, {
    systemPrompt: "Return strictly valid JSON only without markdown code fences.",
    history: [{ role: "user", content: prompt }],
    maxTokens: 1200,
    taskComplexity: "balanced",
  });

  const clean = res.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return { ok: true, data: JSON.parse(clean), routingMeta: res.routingMeta };
  } catch {
    return { ok: true, data: { title: params.topic, description: res.text.trim(), tags: [], hashtags: [], shortScript9x16: "" }, routingMeta: res.routingMeta };
  }
}

export async function generateCatalogLandingPage(params: {
  workspaceId: string;
  prompt: string;
  storeName: string;
}) {
  // Fetch real catalog products so generated landing pages NEVER invent fake prices
  const catalog = await db
    .select({
      name: products.name,
      slug: products.slug,
      price: products.price,
      regularPrice: products.regularPrice,
      stockQuantity: products.stockQuantity,
    })
    .from(products)
    .where(and(eq(products.workspaceId, params.workspaceId), eq(products.isActive, true)))
    .limit(8);

  const catalogLines =
    catalog.length > 0
      ? catalog
          .map((p) => `- ${p.name}: ৳${p.price} (Link: /p/${p.slug}, Stock: ${p.stockQuantity})`)
          .join("\n")
      : "No products found in catalog yet — use placeholder structure labeled 'আপনার পণ্য'.";

  const aiPrompt =
    `আপনি একজন সিনিয়র ফ্রন্টএন্ড ডিজাইনার। "${params.storeName}" দোকানের জন্য একটি আধুনিক, মোবাইল-ফার্স্ট সিঙ্গেল-ফাইল HTML + Tailwind CDN ল্যান্ডিং পেজ তৈরি করুন।\n` +
    `ব্যবহারকারীর নির্দেশনা: ${params.prompt}\n\n` +
    `আসল প্রোডাক্ট ক্যাটালগ (কোনো দাম বানিয়ে লিখবেন না, সরাসরি নিচের দাম ও লিংক ব্যবহার করুন):\n${catalogLines}\n\n` +
    `শুধু সম্পূর্ণ HTML কোড দিন (কোনো markdown fence ছাড়া)।`;

  const res = await completeForWorkspace(params.workspaceId, {
    systemPrompt: "Output clean, responsive, accessible HTML5 using Tailwind CSS CDN. Do not invent prices.",
    history: [{ role: "user", content: aiPrompt }],
    maxTokens: 2500,
    taskComplexity: "power",
  });

  const html = res.text.trim().replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/, "");
  return {
    ok: true,
    html,
    productsSynced: catalog.length,
    routingMeta: res.routingMeta,
  };
}
