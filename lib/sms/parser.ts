/**
 * lib/sms/parser.ts
 *
 * Rule-based SMS parser — extracts business transaction data from
 * Bangla and English SMS messages.
 *
 * Design principles (from AGENT.md §11):
 * - Primary parser is rule-based, NOT AI
 * - Fields not present in SMS → null (never fabricated)
 * - Confidence is calculated from how many fields were successfully extracted
 * - Multiple format patterns are tried in order
 * - Workspace-specific learned rules are applied FIRST
 *
 * Transaction types: SALE | PAYMENT | RETURN | CANCEL | DUE | DELIVERY |
 *                    ORDER | EXPENSE | OTHER | PERSONAL | UNKNOWN
 */

export type TransactionType =
  | "SALE"
  | "PAYMENT"
  | "RETURN"
  | "CANCEL"
  | "DUE"
  | "DELIVERY"
  | "ORDER"
  | "EXPENSE"
  | "OTHER"
  | "PERSONAL"
  | "UNKNOWN";

export type SmsDirection = "INBOX" | "SENT";

export interface ParsedSmsTransaction {
  transactionType: TransactionType;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  confidenceScore: number; // 0.00 – 1.00

  // All nullable — never fabricated
  customerName: string | null;
  productName: string | null;
  quantity: number | null;
  unitPrice: number | null;
  totalAmount: number | null;
  paidAmount: number | null;
  dueAmount: number | null;
  returnAmount: number | null;

  // For AI fallback (not yet implemented — see AGENT.md §11)
  needsAiFallback: boolean;
}

// ─── Workspace-specific learned rule shape ────────────────────────────────────

export interface LearnedRule {
  senderPattern: string | null; // regex or null (match any sender)
  bodyPattern: string;          // regex pattern
  transactionType: TransactionType;
  fieldMappings: Record<string, string>; // { amount: "group1", customer: "group2" }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Extracts a Taka/৳ amount from a string.
 * Handles: "12,500", "12500", "Tk 12,500", "৳12,500", "12.5K", etc.
 */
export function extractAmount(text: string): number | null {
  // Normalize: remove commas, strip Tk/৳/টাকা prefix, handle K suffix
  const cleaned = text
    .replace(/[,।]/g, "")
    .replace(/(?:tk|taka|৳|টাকা)\s*/gi, "")
    .trim();

  // Match digits with optional decimal and K/k suffix
  const match = cleaned.match(/(\d+(?:\.\d+)?)\s*k/i);
  if (match) return Math.round(parseFloat(match[1]) * 1000);

  const direct = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (direct) return parseFloat(direct[1]);

  return null;
}

/**
 * Tries to extract an amount that follows a specific keyword.
 * e.g. "total Tk 12,500" → 12500
 */
function amountAfterKeyword(body: string, keywords: string[]): number | null {
  const escaped = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(
    `(?:${escaped.join("|")})\\s*:?\\s*(?:tk|৳|taka|টাকা)?\\s*([\\d,]+(?:\\.\\d+)?)`,
    "gi"
  );
  const match = pattern.exec(body);
  if (match) return extractAmount(match[1]);
  return null;
}

/**
 * Tries to extract a quantity (pcs/piece/pieces/পিস/পিসি).
 */
function extractQuantity(body: string): number | null {
  const m = body.match(/(\d+)\s*(?:pcs?|piece[s]?|পিস|পিসি)/i);
  if (m) return parseInt(m[1], 10);
  return null;
}

/**
 * Very naive customer name extractor.
 * Looks for "Store", "Trading", "Enterprise", "Brothers" suffixes,
 * or words at the start of the SMS before a comma or number.
 */
function extractCustomerName(body: string): string | null {
  // Match known business suffixes
  const suffixMatch = body.match(
    /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s+(?:Store|Trading|Enterprise|Brothers|Shop|Traders|Mart|Co|Ltd|বিজনেস|ব্যবসা|দোকান))/i
  );
  if (suffixMatch) return suffixMatch[1].trim();

  // Match Bengali store-like names (sequence of Bengali words before a digit)
  const bnMatch = body.match(/^([\u0980-\u09FF\s]+?)(?=\d)/);
  if (bnMatch && bnMatch[1].trim().length > 2) return bnMatch[1].trim();

  return null;
}

/**
 * Determines the transaction type from the SMS body.
 * Returns [type, matchScore] where matchScore is 0–1.
 */
function detectTransactionType(body: string): [TransactionType, number] {
  const lb = body.toLowerCase();

  // PAYMENT indicators
  if (/\b(?:paid|payment|joma|জমা|প্রদান|receive[d]?)\b/i.test(lb)) return ["PAYMENT", 0.9];

  // RETURN indicators
  if (/\b(?:return(?:ed)?|ফেরত|ফেরৎ)\b/i.test(lb)) return ["RETURN", 0.9];

  // CANCEL indicators
  if (/\b(?:cancel(?:led)?|বাতিল)\b/i.test(lb)) return ["CANCEL", 0.9];

  // DUE indicators (without sale keywords)
  if (/\b(?:due|বাকি|বাকী|পাওনা)\b/i.test(lb) && !/\b(?:sale|sold|bikkri|বিক্রি)\b/i.test(lb)) {
    return ["DUE", 0.85];
  }

  // DELIVERY indicators
  if (/\b(?:deliver(?:ed|y)?|পৌঁছান|পাঠানো|dispatch(?:ed)?)\b/i.test(lb)) return ["DELIVERY", 0.85];

  // ORDER indicators
  if (/\b(?:order(?:ed)?|অর্ডার)\b/i.test(lb) && !/\b(?:sale|sold|bikkri|বিক্রি)\b/i.test(lb)) {
    return ["ORDER", 0.8];
  }

  // EXPENSE indicators
  if (/\b(?:expense|cost|খরচ|ব্যয়)\b/i.test(lb)) return ["EXPENSE", 0.85];

  // SALE indicators (broad — check last)
  if (/\b(?:sale|sold|bikkri|বিক্রি|বিক্রয়|pcs|piece|টাকায়|মোট)\b/i.test(lb)) return ["SALE", 0.8];

  return ["UNKNOWN", 0.3];
}

// ─── Main parse function ──────────────────────────────────────────────────────

/**
 * Parses an SMS body (Bangla or English) into a structured transaction.
 * Workspace-learned rules are applied first; built-in rules are the fallback.
 *
 * The rule is: if SMS doesn't contain the field, return null. Never fabricate.
 */
export function parseSms(params: {
  body: string;
  sender: string;
  direction: SmsDirection;
  learnedRules?: LearnedRule[];
}): ParsedSmsTransaction {
  const { body, sender, learnedRules = [] } = params;

  // ── 1. Try workspace-learned rules first ─────────────────────────────────
  for (const rule of learnedRules) {
    try {
      if (rule.senderPattern) {
        const senderRe = new RegExp(rule.senderPattern, "i");
        if (!senderRe.test(sender)) continue;
      }
      const bodyRe = new RegExp(rule.bodyPattern, "i");
      const m = bodyRe.exec(body);
      if (!m) continue;

      // Build result from field mappings
      const groups = m;
      const mapField = (key: string): string | null => {
        const groupRef = rule.fieldMappings[key];
        if (!groupRef) return null;
        const gIdx = parseInt(groupRef.replace("group", ""), 10);
        return groups[gIdx] ?? null;
      };

      const rawAmount = mapField("amount");
      const totalAmount = rawAmount ? extractAmount(rawAmount) : null;
      const rawPaid = mapField("paid");
      const paidAmount = rawPaid ? extractAmount(rawPaid) : null;
      const rawDue = mapField("due");
      const dueAmount = rawDue ? extractAmount(rawDue) : null;
      const rawQty = mapField("quantity");
      const quantity = rawQty ? parseInt(rawQty, 10) : null;

      const score = 0.85; // Learned rules get a decent base score
      return {
        transactionType: rule.transactionType,
        confidence: score >= 0.8 ? "HIGH" : "MEDIUM",
        confidenceScore: score,
        customerName: mapField("customer"),
        productName: mapField("product"),
        quantity,
        unitPrice: null,
        totalAmount,
        paidAmount,
        dueAmount,
        returnAmount: null,
        needsAiFallback: false,
      };
    } catch {
      // Bad regex in a learned rule — skip it
      continue;
    }
  }

  // ── 2. Built-in rule-based parse ─────────────────────────────────────────

  const [transactionType, typeScore] = detectTransactionType(body);

  // Amount extraction
  const totalAmount = amountAfterKeyword(body, [
    "total", "মোট", "amount", "pরিমাণ",
  ]) ?? amountAfterKeyword(body, ["tk", "৳", "taka", "টাকা"]);

  const paidAmount = amountAfterKeyword(body, [
    "paid", "payment", "জমা", "প্রদান",
  ]);

  const dueAmount = amountAfterKeyword(body, [
    "due", "বাকি", "বাকী", "পাওনা",
  ]);

  const returnAmount = transactionType === "RETURN"
    ? (totalAmount ?? amountAfterKeyword(body, ["return", "ফেরত"]))
    : null;

  const quantity = extractQuantity(body);
  const customerName = extractCustomerName(body);

  // Product name: simple heuristic — word(s) before "pcs" or after "product"
  let productName: string | null = null;
  const productMatch = body.match(/(?:product|item|পণ্য)\s+([A-Za-z0-9\s\u0980-\u09FF]+?)(?=\s*\d|\s*,|$)/i);
  if (productMatch) productName = productMatch[1].trim();

  // Unit price: derived only if both quantity and totalAmount are known
  let unitPrice: number | null = null;
  if (quantity && totalAmount && quantity > 0) {
    unitPrice = Math.round((totalAmount / quantity) * 100) / 100;
  }

  // ── Confidence calculation ────────────────────────────────────────────────
  let score = typeScore;
  // Each additional field that was extracted boosts confidence
  if (totalAmount !== null) score += 0.08;
  if (customerName !== null) score += 0.06;
  if (quantity !== null) score += 0.04;
  if (paidAmount !== null) score += 0.04;
  if (dueAmount !== null) score += 0.03;
  if (productName !== null) score += 0.03;
  score = Math.min(1.0, score);

  const confidence: "HIGH" | "MEDIUM" | "LOW" =
    score >= 0.8 ? "HIGH" : score >= 0.5 ? "MEDIUM" : "LOW";

  return {
    transactionType,
    confidence,
    confidenceScore: Math.round(score * 100) / 100,
    customerName,
    productName,
    quantity,
    unitPrice,
    totalAmount,
    paidAmount,
    dueAmount,
    returnAmount,
    needsAiFallback: confidence === "LOW" && transactionType === "UNKNOWN",
  };
}
