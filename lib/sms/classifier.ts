/**
 * lib/sms/classifier.ts
 *
 * Business SMS Classifier — decides whether an SMS is business-related
 * or personal. Personal SMS are NEVER uploaded to the server.
 *
 * Classification order:
 * 1. Exact-match ignored sender → PERSONAL
 * 2. Trusted sender match → BUSINESS
 * 3. Keyword scan (Bangla + English built-in list + workspace custom keywords) → BUSINESS
 * 4. Everything else → PERSONAL
 */

export interface ClassifierConfig {
  trustedSenders: string[];   // phone numbers or alphanumeric sender IDs
  ignoredSenders: string[];   // always personal
  customKeywords: string[];   // extra keywords added by the workspace
}

// ── Built-in business keyword list (Bangla + English) ──────────────────────
const BUILTIN_KEYWORDS_EN = [
  "sale", "sold", "pcs", "piece", "pieces", "payment", "paid", "due",
  "return", "total", "tk", "taka", "bill", "invoice", "order", "delivery",
  "delivered", "received", "credit", "debit", "amount", "price", "qty",
  "quantity", "balance", "discount", "advance", "deposit", "withdraw",
  "purchase", "bought", "expense", "profit", "loss", "stock", "item",
];

const BUILTIN_KEYWORDS_BN = [
  "টাকা", "৳", "মাল", "বিক্রি", "জমা", "বাকি", "পেমেন্ট", "পেইড",
  "রিটার্ন", "মোট", "পিস", "পিসি", "পণ্য", "ক্রয়", "বিক্রয়",
  "ডেলিভারি", "অর্ডার", "পরিমাণ", "দাম", "মূল্য", "হিসাব",
  "প্রাপ্তি", "ক্যাশ", "কিস্তি", "বাকী",
];

const ALL_BUILTIN: string[] = [...BUILTIN_KEYWORDS_EN, ...BUILTIN_KEYWORDS_BN];

/**
 * Returns true if the SMS body or sender contains any business keyword.
 */
function hasBusinessKeyword(
  body: string,
  sender: string,
  customKeywords: string[]
): boolean {
  const lowerBody = body.toLowerCase();
  const lowerSender = sender.toLowerCase();
  const combined = lowerBody + " " + lowerSender;

  const allKeywords = [...ALL_BUILTIN, ...customKeywords.map((k) => k.toLowerCase())];

  return allKeywords.some((kw) => combined.includes(kw));
}

/**
 * Normalizes a sender string for comparison (strip +, spaces, dashes).
 */
function normalizeSender(s: string): string {
  return s.replace(/[\s\-+]/g, "").toLowerCase();
}

export type ClassificationResult = "BUSINESS" | "PERSONAL";

/**
 * Classify a single SMS.
 * Returns "BUSINESS" if the SMS should be parsed for transactions,
 * "PERSONAL" if it should be silently dropped.
 */
export function classifySms(params: {
  sender: string;
  body: string;
  config: ClassifierConfig;
}): ClassificationResult {
  const { sender, body, config } = params;
  const normSender = normalizeSender(sender);

  // 1. Explicitly ignored sender → always personal
  const ignored = config.ignoredSenders.some(
    (s) => normalizeSender(s) === normSender
  );
  if (ignored) return "PERSONAL";

  // 2. Trusted sender → always business
  const trusted = config.trustedSenders.some(
    (s) => normalizeSender(s) === normSender
  );
  if (trusted) return "BUSINESS";

  // 3. Keyword scan
  if (hasBusinessKeyword(body, sender, config.customKeywords)) {
    return "BUSINESS";
  }

  return "PERSONAL";
}
