/**
 * Enterprise Web Scraper & HTML Cleaner for Omnichat Knowledge Engine.
 *
 * Designed to reliably fetch and parse e-commerce stores, business websites,
 * service pages, and FAQs while stripping web clutter (ads, scripts, styles, navs).
 */

export interface ScrapedWebsiteResult {
  url: string;
  title: string;
  description?: string;
  cleanText: string;
  detectedPhones: string[];
  detectedEmails: string[];
  charCount: number;
}

/**
 * Normalizes input URL by adding protocol if missing and validating format.
 */
export function normalizeUrl(input: string): string {
  let trimmed = input.trim();
  if (!trimmed) {
    throw new Error("দয়া করে একটি বৈধ ওয়েবসাইট লিংক (URL) প্রদান করুন।");
  }

  // Prepend https:// if protocol is missing
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      throw new Error("ওয়েবসাইট ডোমেইনটি সঠিক নয়। (উদাহরণ: https://mystore.com)");
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof Error && err.message.includes("ওয়েবসাইট")) {
      throw err;
    }
    throw new Error("প্রদত্ত লিংকটি (URL) সঠিক নয়। দয়া করে সঠিক লিংক দিন।");
  }
}

/**
 * Strips HTML clutter and converts semantic elements to clean markdown text.
 */
export function cleanHtmlContent(html: string): {
  title: string;
  description?: string;
  text: string;
  phones: string[];
  emails: string[];
} {
  // Extract Title
  let title = "";
  const ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (ogTitleMatch && ogTitleMatch[1]) {
    title = ogTitleMatch[1].trim();
  } else if (titleTagMatch && titleTagMatch[1]) {
    title = titleTagMatch[1].trim();
  }

  // Extract Meta Description
  let description = "";
  const metaDescMatch =
    html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
    html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i);
  if (metaDescMatch && metaDescMatch[1]) {
    description = metaDescMatch[1].trim();
  }

  // Remove scripts, styles, noscript, svg, iframes, footers, headers, navs, aside
  let processed = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, " ")
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, "\n\n")
    .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, "\n\n")
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, "\n\n")
    .replace(/<aside\b[^<]*(?:(?!<\/aside>)<[^<]*)*<\/aside>/gi, "\n\n");

  // Convert headings to Markdown
  processed = processed
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, "\n\n# $1\n\n")
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, "\n\n## $1\n\n")
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "\n\n### $1\n\n")
    .replace(/<h[4-6][^>]*>(.*?)<\/h[4-6]>/gi, "\n\n#### $1\n\n");

  // Convert lists
  processed = processed
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "\n- $1")
    .replace(/<ul[^>]*>/gi, "\n")
    .replace(/<\/ul>/gi, "\n")
    .replace(/<ol[^>]*>/gi, "\n")
    .replace(/<\/ol>/gi, "\n");

  // Convert line breaks and paragraphs
  processed = processed
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<p[^>]*>/gi, "\n\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<div[^>]*>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<tr[^>]*>/gi, "\n")
    .replace(/<td[^>]*>(.*?)<\/td>/gi, " | $1")
    .replace(/<th[^>]*>(.*?)<\/th>/gi, " | $1");

  // Strip remaining HTML tags
  processed = processed.replace(/<[^>]+>/g, " ");

  // Decode common HTML entities
  processed = processed
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&times;/g, "x")
    .replace(/&#x20B9;|&yen;|&pound;|&euro;/g, "Tk ");

  // Clean extra spaces while keeping clean linebreaks
  const lines = processed
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const cleanText = lines.join("\n").replace(/\n{3,}/g, "\n\n");

  // Extract phones (BD mobile numbers or international format)
  const phoneRegex = /(?:\+?880|0)1[3-9]\d{8}|\+?[1-9]\d{1,14}/g;
  const rawPhones = cleanText.match(phoneRegex) || [];
  const phones = Array.from(new Set(rawPhones.filter((p) => p.length >= 10 && p.length <= 15))).slice(0, 5);

  // Extract emails
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const rawEmails = cleanText.match(emailRegex) || [];
  const emails = Array.from(new Set(rawEmails.map((e) => e.toLowerCase()))).slice(0, 5);

  return {
    title: title || "Scraped Web Page",
    description: description || undefined,
    text: cleanText.slice(0, 25000), // Max 25k chars
    phones,
    emails,
  };
}

/**
 * Fetches website with standard browser headers, timeout, and friendly errors.
 */
export async function scrapeWebsite(rawUrl: string): Promise<ScrapedWebsiteResult> {
  const url = normalizeUrl(rawUrl);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000); // 15s timeout

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Omnichat/1.0",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "bn,en-US;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
      },
    });

    clearTimeout(timeoutId);

    if (res.status === 403 || res.status === 503) {
      throw new Error(
        `ওয়েবসাইটটিতে অটোমেশন বা বট গার্ড সক্রিয় রয়েছে (HTTP ${res.status})। আপনি ব্রাউজারে সাইটটি খুলে মূল লেখাগুলো কপি করে নিচে "ম্যানুয়াল টেক্সট" অপশনে পেস্ট করে দিলে AI সাথে সাথে তা সাজিয়ে দেবে।`
      );
    }

    if (res.status === 404) {
      throw new Error(`ওয়েব পেইজটি খুঁজে পাওয়া যায়নি (404 Not Found)। লিঙ্কটি সঠিক কিনা চেক করুন।`);
    }

    if (!res.ok) {
      throw new Error(`ওয়েবসাইট থেকে তথ্য আনা সম্ভব হয়নি (HTTP ${res.status})। অনুগ্রহ করে লিংকটি পুনরায় চেক করুন।`);
    }

    const contentType = res.headers.get("content-type") || "";
    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml") &&
      !contentType.includes("text/plain")
    ) {
      throw new Error(
        `প্রদত্ত লিংকটি একটি ওয়েব পেইজ নয় (${contentType})। দয়া করে ওয়েবসাইটের মূল পেইজের লিংক দিন।`
      );
    }

    const html = await res.text();
    if (!html || html.trim().length < 50) {
      throw new Error("ওয়েবসাইটটিতে কোনো পাঠযোগ্য তথ্য বা টেক্সট পাওয়া যায়নি।");
    }

    const parsed = cleanHtmlContent(html);

    if (!parsed.text || parsed.text.trim().length < 40) {
      throw new Error(
        "ওয়েবসাইট থেকে পর্যাপ্ত টেক্সট ডাটা পাওয়া যায়নি (সম্ভবত সাইটটি ফুল ক্লায়েন্ট জাভাস্ক্রিপ্টে রেন্ডার হয়)। সাইটটির তথ্য কপি করে সরাসরি ম্যানুয়াল বক্সে পেস্ট করুন।"
      );
    }

    return {
      url,
      title: parsed.title,
      description: parsed.description,
      cleanText: parsed.text,
      detectedPhones: parsed.phones,
      detectedEmails: parsed.emails,
      charCount: parsed.text.length,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);

    if (err instanceof Error) {
      if (err.name === "AbortError") {
        throw new Error("ওয়েবসাইটটি রেসপন্স করতে ১৫ সেকেন্ডের বেশি সময় নিয়েছে (Request Timeout)।");
      }
      if (err.message.includes("ENOTFOUND") || err.message.includes("getaddrinfo")) {
        throw new Error("ওয়েবসাইট ডোমেইনটি ইন্টারনেটে পাওয়া যায়নি (DNS Error)। স্পেলিং চেক করুন।");
      }
      if (err.message.includes("ECONNREFUSED")) {
        throw new Error("ওয়েবসাইট সার্ভারের সাথে কানেকশন রিফিউজড হয়েছে। সাইটটি সক্রিয় কিনা চেক করুন।");
      }
      throw err;
    }
    throw new Error("ওয়েবসাইট ভিজিট করার সময় অপ্রত্যাশিত ত্রুটি ঘটেছে।");
  }
}
