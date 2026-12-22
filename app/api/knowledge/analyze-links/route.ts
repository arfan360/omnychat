import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { scrapeWebsite, normalizeUrl } from "@/lib/knowledge/scraper";
import { completeForWorkspace } from "@/lib/ai/provider";

const LinkItemSchema = z.object({
  platform: z.enum(["website", "facebook", "instagram", "whatsapp", "twitter", "tiktok", "other"]),
  url: z.string().trim().min(3).max(500),
});

const AnalyzeLinksSchema = z.object({
  links: z.array(LinkItemSchema).min(1).max(12),
  extraNotes: z.string().max(4000).optional(),
  customTitle: z.string().max(160).optional(),
});

const SOCIAL_LOGIN_HOSTS = [
  "facebook.com",
  "fb.com",
  "instagram.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
];

function isBlockedInternalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h.endsWith(".local") ||
    h.startsWith("127.") ||
    h.startsWith("10.") ||
    h.startsWith("192.168.") ||
    h.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  ) {
    return true;
  }
  return false;
}

export interface LinkAnalysisResult {
  platform: string;
  url: string;
  status: "success" | "limited" | "failed";
  message: string;
  charCount: number;
}

/**
 * Multi-Link Knowledge Brain Analyzer.
 * Accepts Website, Facebook, Instagram, WhatsApp, Twitter/X, TikTok links together,
 * safely fetches accessible content, reports honest per-link status, and drafts a
 * structured editable Bangla summary ("আমি যা বুঝেছি") for owner review before saving.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "অনুমোদিত নয় (Not authenticated)" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "কোনো অ্যাক্টিভ ওয়ার্কস্পেস পাওয়া যায়নি।" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = AnalyzeLinksSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "কমপক্ষে একটি বৈধ লিংক দিন (সর্বোচ্চ ১২টি)।" },
      { status: 400 }
    );
  }

  const workspaceId = context.activeWorkspace.id;
  const workspaceName = context.activeWorkspace.name;
  const { links, extraNotes, customTitle } = parsed.data;

  const detectedPhones = new Set<string>();
  const detectedEmails = new Set<string>();
  const extractedSections: string[] = [];
  const validNormalizedLinks: Array<{ platform: string; url: string }> = [];

  const linkResults: LinkAnalysisResult[] = await Promise.all(
    links.map(async (item): Promise<LinkAnalysisResult> => {
      // Handle WhatsApp bare numbers or wa.me links cleanly
      if (item.platform === "whatsapp") {
        const digits = item.url.replace(/\D/g, "");
        if (digits.length >= 8 && digits.length <= 15) {
          detectedPhones.add(digits);
          const waUrl = item.url.includes("wa.me") || item.url.includes("whatsapp.com")
            ? item.url
            : `https://wa.me/${digits}`;
          validNormalizedLinks.push({ platform: "whatsapp", url: waUrl });
          extractedSections.push(`## WHATSAPP\nWhatsApp নম্বর/লিংক: ${waUrl} (${digits})`);
          return {
            platform: item.platform,
            url: waUrl,
            status: "success",
            message: `WhatsApp নম্বর (${digits}) শনাক্ত হয়েছে`,
            charCount: digits.length,
          };
        }
      }

      let safeUrl = "";
      try {
        safeUrl = normalizeUrl(item.url);
        const u = new URL(safeUrl);
        if (!["http:", "https:"].includes(u.protocol) || isBlockedInternalHost(u.hostname)) {
          throw new Error("নিরাপত্তার কারণে এই অভ্যন্তরীণ বা অবৈধ লিংক পড়া যাবে না।");
        }
        validNormalizedLinks.push({ platform: item.platform, url: safeUrl });

        const isSocialLoginHost = SOCIAL_LOGIN_HOSTS.some((d) => u.hostname.toLowerCase().includes(d));

        try {
          const scraped = await scrapeWebsite(safeUrl);
          scraped.detectedPhones.forEach((p) => detectedPhones.add(p));
          scraped.detectedEmails.forEach((e) => detectedEmails.add(e));
          extractedSections.push(
            `## ${item.platform.toUpperCase()} (${safeUrl})\nশিরোনাম: ${scraped.title}\n${scraped.cleanText.slice(0, 6000)}`
          );
          return {
            platform: item.platform,
            url: safeUrl,
            status: "success",
            message: `${scraped.charCount} অক্ষরের তথ্য পড়া হয়েছে`,
            charCount: scraped.charCount,
          };
        } catch (scrapeErr) {
          const errMsg = scrapeErr instanceof Error ? scrapeErr.message : "পড়া যায়নি";
          if (isSocialLoginHost) {
            extractedSections.push(
              `## ${item.platform.toUpperCase()} (${safeUrl})\nনোট: সোশ্যাল প্ল্যাটফর্মটি সরাসরি স্ক্র্যাপ করা যায়নি (লগইন/সিকিউরিটি সীমা)। লিংকটি সংরক্ষিত রাখা হলো।`
            );
            return {
              platform: item.platform,
              url: safeUrl,
              status: "limited",
              message: "লিংক সংরক্ষিত — লগইন সীমার কারণে পেজের লেখা নিজে পেস্ট করতে পারেন",
              charCount: 0,
            };
          }
          return {
            platform: item.platform,
            url: safeUrl,
            status: "failed",
            message: errMsg.slice(0, 120),
            charCount: 0,
          };
        }
      } catch (normErr) {
        return {
          platform: item.platform,
          url: item.url,
          status: "failed",
          message: normErr instanceof Error ? normErr.message : "অবৈধ লিংক",
          charCount: 0,
        };
      }
    })
  );

  if (extraNotes?.trim()) {
    extractedSections.push(`## মালিকের অতিরিক্ত নির্দেশনা ও তথ্য\n${extraNotes.trim()}`);
  }

  const phones = Array.from(detectedPhones);
  const emails = Array.from(detectedEmails);
  const linksHeader = validNormalizedLinks
    .map((l) => `- [${l.platform.toUpperCase()}] ${l.url}`)
    .join("\n");

  const draftTitle = customTitle?.trim() || `${workspaceName} — মাস্টার বিজনেস ব্রেইন`;

  const fallbackDraft = [
    `# ${draftTitle}`,
    "",
    "### সংযুক্ত অফিসিয়াল লিংকসমূহ",
    linksHeader || "- কোনো বৈধ লিংক পাওয়া যায়নি",
    "",
    "### আমি যা সংগ্রহ করতে পেরেছি",
    extractedSections.length > 0
      ? extractedSections.join("\n\n").slice(0, 5000)
      : "কোনো সরাসরি টেক্সট পাওয়া যায়নি। দয়া করে এখানে আপনার ব্যবসার পণ্য, দাম, ডেলিভারি ও যোগাযোগের তথ্য লিখে দিন।",
    phones.length ? `\n### শনাক্তকৃত ফোন নম্বর\n${phones.join(", ")}` : "",
    emails.length ? `\n### শনাক্তকৃত ইমেইল\n${emails.join(", ")}` : "",
    "",
    "### মালিকের সংশোধনী নোট",
    "- এখানে ভুল কোনো তথ্য থাকলে ঠিক করুন এবং বাদ পড়া পণ্য/দাম/পলিসি যোগ করে সেভ করুন।",
  ]
    .filter((x) => x !== undefined)
    .join("\n")
    .trim();

  let aiSummary = fallbackDraft;
  let usedAi = false;

  if (extractedSections.length > 0) {
    const prompt = [
      `তুমি "${workspaceName}" ব্যবসার নলেজ আর্কিটেক্ট।`,
      `নিচে একাধিক লিংক ও মালিকের দেওয়া নোট থেকে সংগৃহীত কাঁচা তথ্য দেওয়া হলো।`,
      `তোমার কাজ: পরিষ্কার, সহজ ও নির্ভুল বাংলায় একটি "আমি যা বুঝেছি" খসড়া (draft) তৈরি করা, যাতে মালিক পড়ে ভুল থাকলে সংশোধন করতে পারে এবং অনুমোদন দিলেই AI চ্যাট ও ভয়েস কল এই নলেজ ব্যবহার করে উত্তর দেয়।`,
      `কঠোর নিয়ম:`,
      `- কোনো কাল্পনিক দাম, ডিসকাউন্ট, ঠিকানা বা ফোন নম্বর বানাবে না।`,
      `- যে তথ্য পাওয়া যায়নি, সেখানে স্পষ্টভাবে লিখবে: "[মালিক পূরণ করবেন]"।`,
      `- কোনো স্টার চিহ্ন (**) বা আজেবাজে ইমোজি ব্যবহার করবে না; পরিষ্কার শিরোনাম ও ড্যাশ (-) বুলেট ব্যবহার করবে।`,
      ``,
      `এই কাঠামো মেনে লেখো:`,
      `# ${draftTitle}`,
      `### সংযুক্ত অফিসিয়াল লিংকসমূহ`,
      linksHeader,
      `### ব্যবসার পরিচিতি`,
      `### পণ্য, সেবা ও মূল্যতালিকা`,
      `### অর্ডার, ডেলিভারি ও পেমেন্ট নিয়ম`,
      `### রিটার্ন ও রিফান্ড পলিসি`,
      `### যোগাযোগ ও সময়সূচি`,
      phones.length ? `(শনাক্তকৃত ফোন: ${phones.join(", ")})` : "",
      emails.length ? `(শনাক্তকৃত ইমেইল: ${emails.join(", ")})` : "",
      `### সাধারণ প্রশ্নোত্তর (FAQ)`,
      `### যা যাচাই বা যোগ করা প্রয়োজন`,
      ``,
      `সংগৃহীত তথ্য:`,
      extractedSections.join("\n\n").slice(0, 14000),
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const completion = await completeForWorkspace(workspaceId, {
        systemPrompt: "তুমি একজন নির্ভুল বাংলা বিজনেস নলেজ কিউরেটর। পরিষ্কার, সংক্ষিপ্ত ও বাস্তব তথ্যভিত্তিক বাংলা লেখো।",
        history: [{ role: "user", content: prompt }],
        maxTokens: 1600,
        timeoutMs: 18_000,
      });
      if (completion.text && completion.text.trim().length > 40 && !completion.text.includes("এই মুহূর্তে আমাদের সিস্টেমে সামান্য কাজ চলছে")) {
        aiSummary = completion.text.trim();
        usedAi = true;
      }
    } catch {
      // Gracefully keep structured fallbackDraft
    }
  }

  return NextResponse.json({
    ok: true,
    title: draftTitle,
    links: validNormalizedLinks,
    linkResults,
    aiSummary,
    usedAi,
    detectedPhones: phones,
    detectedEmails: emails,
  });
}
