import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { scrapeWebsite } from "@/lib/knowledge/scraper";
import { completeForWorkspace } from "@/lib/ai/provider";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "অনুমোদিত নয় (Not authenticated)" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "কোনো অ্যাক্টিভ ওয়ার্কস্পেস পাওয়া যায়নি।" }, { status: 404 });
  }

  const workspaceId = context.activeWorkspace.id;
  const workspaceName = context.activeWorkspace.name;

  try {
    const body = await request.json().catch(() => ({}));
    const { url, directText, customTitle } = body;

    let sourceUrl = "";
    let pageTitle = customTitle || "";
    let extractedContent = "";
    let detectedPhones: string[] = [];
    let detectedEmails: string[] = [];

    if (url && typeof url === "string" && url.trim()) {
      const scraped = await scrapeWebsite(url);
      sourceUrl = scraped.url;
      pageTitle = customTitle || scraped.title;
      extractedContent = scraped.cleanText;
      detectedPhones = scraped.detectedPhones;
      detectedEmails = scraped.detectedEmails;
    } else if (directText && typeof directText === "string" && directText.trim()) {
      extractedContent = directText.trim();
      pageTitle = customTitle || `${workspaceName} - স্টোর নলেজ ডিরেক্ট টেক্সট`;
    } else {
      return NextResponse.json(
        { error: "দয়া করে একটি ওয়েবসাইট লিংক (URL) অথবা টেক্সট প্রদান করুন।" },
        { status: 400 }
      );
    }

    // Call AI to synthesize a professional, well-structured Knowledge Profile
    const aiPrompt = [
      `You are an expert AI business and store knowledge architect.`,
      `The store/business name is: "${workspaceName}".`,
      sourceUrl ? `The source website URL is: ${sourceUrl}` : "",
      `We have scraped or extracted raw text from the store's website.`,
      `Your task is to write a well-organized, accurate, and comprehensive Store Knowledge Profile in natural Bengali (বাংলা) so that:`,
      `1. The shop owner (দোকান মালিক) can easily read and verify it.`,
      `2. The shop owner can add or edit anything directly.`,
      `3. When saved, AI voice callers and chat agents will answer customer questions strictly based on this document.`,
      ``,
      `STRICT INTEGRITY RULES:`,
      `- Do NOT make up fake prices, discounts, phone numbers, or promises not in the text.`,
      `- If a piece of information is found in the text, extract it clearly.`,
      `- If a category (e.g. Return policy or delivery charge) was not mentioned in the website, explicitly write:`,
      `  "*(দোকান মালিকের নোট: এই তথ্যটি সাইটে পাওয়া যায়নি, প্রয়োজন হলে এডিটর থেকে আপনার নিয়ম লিখে দিন)*"`,
      ``,
      `STRUCTURE YOUR OUTPUT IN THIS EXACT MARKDOWN FORMAT:`,
      `# ${pageTitle}`,
      ``,
      `### 🏪 ব্যবসা / প্রতিষ্ঠানের পরিচিতি (About the Business)`,
      `- ব্যবসার নাম ও মূল কাজ কি কি।`,
      ``,
      `### 🛍️ পণ্য ও সেবাসমূহ এবং মূল্যতালিকা (Products, Services & Pricing)`,
      `- যে যে পণ্য বা সেবার নাম ও মূল্য পাওয়া গেছে তা পয়েন্ট আকারে লিখুন।`,
      ``,
      `### 🚚 অর্ডার ও ডেলিভারি সংক্রান্ত নিয়মাবলী (Delivery & Orders)`,
      `- ডেলিভারি এরিয়া, চার্জ ও ডেলিভারি সময়ের বিবরণ।`,
      ``,
      `### 🔄 রিটার্ন, রিফান্ড ও এক্সচেঞ্জ পলিসি (Return & Refund Policies)`,
      `- কাস্টমার কীভাবে রিটার্ন বা রিফান্ড পেতে পারে।`,
      ``,
      `### 💳 পেমেন্ট মাধ্যমসমূহ (Payment Methods)`,
      `- ক্যাশ অন ডেলিভারি, বিকাশ, নগদ বা কার্ড ইত্যাদি পেমেন্ট মাধ্যম।`,
      ``,
      `### 📞 যোগাযোগ ও ঠিকানা (Contact & Address)`,
      `- ফোন নম্বর, হোয়াটসঅ্যাপ, ইমেইল, শোরুম বা অফিসের ঠিকানা ও খোলার সময়।`,
      detectedPhones.length ? `  (সাইটে প্রাপ্ত নম্বর: ${detectedPhones.join(", ")})` : "",
      detectedEmails.length ? `  (সাইটে প্রাপ্ত ইমেইল: ${detectedEmails.join(", ")})` : "",
      ``,
      `### ❓ সাধারণ প্রশ্নোত্তর (Top FAQs)`,
      `- কাস্টমার যে প্রশ্নগুলো বেশি করতে পারেন তার ৩-৫টি সরাসরি প্রশ্ন ও উত্তর।`,
      ``,
      `RAW EXTRACTED WEBSITE CONTENT:`,
      `"""`,
      extractedContent.slice(0, 18000),
      `"""`,
    ]
      .filter(Boolean)
      .join("\n");

    let aiSummary = "";
    try {
      const completion = await completeForWorkspace(workspaceId, {
        systemPrompt: "You are a professional business knowledge curator. Output clean Bengali markdown with high clarity.",
        history: [{ role: "user", content: aiPrompt }],
        maxTokens: 1800,
      });
      aiSummary = completion.text.trim();
    } catch (aiErr) {
      console.error("AI knowledge synthesis fallback to raw text:", aiErr);
      // Fallback: If AI synthesis has an error, format raw text into clean markdown template
      aiSummary = `# ${pageTitle}\n\n[ওয়েবসাইট লিংক: ${sourceUrl || "ম্যানুয়াল"}]\n\n${extractedContent.slice(0, 5000)}`;
    }

    return NextResponse.json({
      ok: true,
      url: sourceUrl,
      title: pageTitle,
      rawContentSnippet: extractedContent.slice(0, 500),
      aiSummary,
      detectedPhones,
      detectedEmails,
      charCount: extractedContent.length,
    });
  } catch (err: unknown) {
    console.error("Error in /api/knowledge/scrape:", err);
    const errorMessage = err instanceof Error ? err.message : "ওয়েবসাইট স্ক্র্যাপ করার সময় ত্রুটি ঘটেছে।";
    return NextResponse.json({ error: errorMessage }, { status: 400 });
  }
}
