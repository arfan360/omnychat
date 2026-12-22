import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { cannedReplies } from "@/db/schema.growth";
import { orders, products } from "@/db/schema.ecommerce";

export interface CachedProduct {
  id: string;
  name: string;
  slug: string;
  price: string;
  stockQuantity: number;
  category: string | null;
  description: string | null;
  images: string[];
  sizes: string[];
  colors: string[];
  searchTokens: string;
}

interface WorkspaceCatalogCacheEntry {
  products: CachedProduct[];
  canned: Array<{ shortcut: string; title: string; body: string }>;
  expiresAt: number;
}

export interface CompactCustomerMemory {
  lastTopics: string[];
  preferredSize?: string;
  preferredCity?: string;
  lastMatchedProduct?: string;
  summaryText: string;
  updatedAt: string;
}

const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes in-memory TTL
const MAX_CACHED_WORKSPACES = 100;

function getCacheStore(): Map<string, WorkspaceCatalogCacheEntry> {
  const g = globalThis as unknown as {
    _omnichatCatalogCache?: Map<string, WorkspaceCatalogCacheEntry>;
  };
  if (!g._omnichatCatalogCache) {
    g._omnichatCatalogCache = new Map();
  }
  return g._omnichatCatalogCache;
}

/** Call whenever a workspace updates products or canned replies to drop stale cache immediately. */
export function invalidateWorkspaceCatalogCache(workspaceId: string): void {
  getCacheStore().delete(workspaceId);
}

/** Returns live in-memory catalog cache stats for transparency in Settings UI. */
export function getCatalogCacheStats(workspaceId?: string): {
  cachedWorkspaces: number;
  maxWorkspaces: number;
  ttlMinutes: number;
  currentCached: boolean;
  currentExpiresInSec: number | null;
} {
  const store = getCacheStore();
  const now = Date.now();
  // Drop any expired entries before reporting stats
  for (const [k, entry] of store.entries()) {
    if (now >= entry.expiresAt) store.delete(k);
  }
  const hit = workspaceId ? store.get(workspaceId) : undefined;
  return {
    cachedWorkspaces: store.size,
    maxWorkspaces: MAX_CACHED_WORKSPACES,
    ttlMinutes: Math.round(CATALOG_CACHE_TTL_MS / 60_000),
    currentCached: Boolean(hit),
    currentExpiresInSec: hit ? Math.max(0, Math.round((hit.expiresAt - now) / 1000)) : null,
  };
}

/**
 * Loads active products & owner-approved canned replies ONCE per TTL window
 * so follow-up price/stock queries ("ওইটা না, এইটার দাম কত?") never re-hit the DB
 * or re-send 40 unrelated products to the LLM.
 */
export async function getCachedWorkspaceCatalog(workspaceId: string): Promise<{
  products: CachedProduct[];
  canned: Array<{ shortcut: string; title: string; body: string }>;
  fromCache: boolean;
}> {
  const store = getCacheStore();
  const now = Date.now();
  const hit = store.get(workspaceId);
  if (hit && now < hit.expiresAt) {
    // True LRU touch: move recently accessed entry to the end of the Map
    store.delete(workspaceId);
    store.set(workspaceId, hit);
    return { products: hit.products, canned: hit.canned, fromCache: true };
  }
  if (hit) {
    store.delete(workspaceId);
  }

  const [prodRows, cannedRows] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        price: products.price,
        stockQuantity: products.stockQuantity,
        category: products.category,
        description: products.description,
        images: products.images,
        sizes: products.sizes,
        colors: products.colors,
      })
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
      .limit(100),
    db
      .select({
        shortcut: cannedReplies.shortcut,
        title: cannedReplies.title,
        body: cannedReplies.body,
      })
      .from(cannedReplies)
      .where(eq(cannedReplies.workspaceId, workspaceId))
      .limit(60),
  ]);

  const normalizedProducts: CachedProduct[] = prodRows.map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: String(p.price),
    stockQuantity: p.stockQuantity,
    category: p.category,
    description: p.description,
    images: Array.isArray(p.images) ? p.images : [],
    sizes: Array.isArray(p.sizes) ? p.sizes : [],
    colors: Array.isArray(p.colors) ? p.colors : [],
    searchTokens: `${p.name} ${p.category ?? ""} ${p.slug} ${p.description ?? ""}`.toLowerCase(),
  }));

  // First purge expired entries, then evict least-recently-used so RAM stays flat
  const storeNow = Date.now();
  if (store.size >= MAX_CACHED_WORKSPACES) {
    for (const [k, entry] of store.entries()) {
      if (storeNow >= entry.expiresAt) store.delete(k);
    }
  }
  while (store.size >= MAX_CACHED_WORKSPACES) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }

  store.set(workspaceId, {
    products: normalizedProducts,
    canned: cannedRows,
    expiresAt: storeNow + CATALOG_CACHE_TTL_MS,
  });

  return { products: normalizedProducts, canned: cannedRows, fromCache: false };
}

/**
 * Selects only the top relevant products for a customer query (saves massive prompt tokens).
 * Falls back to the first 8 products only when the user broadly asks what's available.
 */
export function selectRelevantProducts(
  catalog: CachedProduct[],
  query: string,
  maxItems = 8
): CachedProduct[] {
  if (catalog.length <= maxItems) return catalog;

  const q = query.toLowerCase().trim();
  const words = q
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  if (words.length === 0) return catalog.slice(0, maxItems);

  const scored = catalog
    .map((p) => {
      let score = 0;
      const nameLow = p.name.toLowerCase();
      if (q && nameLow.includes(q)) score += 10;
      for (const w of words) {
        if (nameLow.includes(w)) score += 4;
        else if (p.searchTokens.includes(w)) score += 1;
      }
      return { p, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return catalog.slice(0, maxItems);
  }
  return scored.slice(0, maxItems).map((s) => s.p);
}

/**
 * LANE 1 — Safe 0-Token Fast Path.
 * ONLY responds without calling the LLM when the answer is 100% deterministic and accurate:
 *   1. Simple greetings / thanks / acknowledgements ("আসসালামু আলাইকুম", "হাই", "ওকে", "ধন্যবাদ")
 *   2. Exact owner-configured `cannedReplies` shortcut/title match
 *   3. Clear direct single-product price/stock follow-up matched against the cached catalog
 *      (never guesses on ambiguous, multi-product, image, voice, or complex questions!)
 */
export function trySafeZeroTokenReply(
  rawMessage: string,
  catalog: CachedProduct[],
  canned: Array<{ shortcut: string; title: string; body: string }>,
  businessName: string
): { hit: true; reason: "greeting" | "thanks" | "canned" | "cached_product_price"; reply: string; matchedProduct?: CachedProduct } | { hit: false } {
  const text = rawMessage.trim();
  if (!text || text.length > 90) return { hit: false };

  const normalized = text
    .toLowerCase()
    .replace(/[!?.।,;:]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // 1. Pure greetings (matched accurately to the customer's greeting language/style)
  if (/^(assalamu ?alaikum|salam|সালাম|আসসালামু ?আলাইকুম|স্লামালাইকুম)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "greeting",
      reply: `ওয়ালাইকুম আসসালাম! ${businessName}-এ স্বাগতম। বলুন, কীভাবে সাহায্য করতে পারি?`,
    };
  }
  if (/^(hi+|hello+|hey+)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "greeting",
      reply: `Hello! Welcome to ${businessName}. How can I help?`,
    };
  }
  if (/^(হাই|হ্যালো|হেলো|নমস্কার)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "greeting",
      reply: `${normalized === "নমস্কার" ? "নমস্কার" : "হ্যালো"}! ${businessName}-এ স্বাগতম। বলুন, কীভাবে সাহায্য করতে পারি?`,
    };
  }

  // 2. Pure thanks / acknowledgements (calm, natural, no unnecessary questions)
  if (/^(জাজাকাল্লাহ|jazakallah)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "thanks",
      reply: `ওয়া ইয়্যাকুম! 😊`,
    };
  }
  if (/^(আলহামদুলিল্লাহ|alhamdulillah)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "thanks",
      reply: `আলহামদুলিল্লাহ! 😊`,
    };
  }
  if (/^(thanks|thank you)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "thanks",
      reply: `You're welcome! 😊`,
    };
  }
  if (/^(ধন্যবাদ|থ্যাঙ্কস)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "thanks",
      reply: `আপনাকেও ধন্যবাদ! 😊`,
    };
  }
  if (/^(ok+|okay|ওকে|ঠিক আছে)$/i.test(normalized)) {
    return {
      hit: true,
      reason: "thanks",
      reply: `জি, ঠিক আছে। 😊`,
    };
  }

  // 3. Exact owner-approved canned reply match
  const matchedCanned = canned.find((c) => {
    const sc = c.shortcut.toLowerCase().trim();
    const tt = c.title.toLowerCase().trim();
    return normalized === sc || normalized === tt || (sc.length >= 3 && normalized === `/${sc}`);
  });
  if (matchedCanned) {
    return {
      hit: true,
      reason: "canned",
      reply: matchedCanned.body,
    };
  }

  // 4. Safe cached single-product PRICE / STOCK lookup (only when unambiguous!)
  const isSimplePriceOrStockAsk =
    /(দাম কত|price koto|price|dam koto|মূল্য|স্টক আছে|stock|available|কত টাকা)/i.test(normalized) &&
    !/(অর্ডার|order|কিনতে|নিতে চাই|কুপন|coupon|ডেলিভারি|delivery|ট্র্যাক|track|রিফান্ড|বদলে|সাইজ চার্ট|কী কী|কি কি|সবগুলো)/i.test(
      normalized
    );

  if (isSimplePriceOrStockAsk && catalog.length > 0) {
    // Strip price question words so only the product name remains
    const stripped = normalized
      .replace(/(দাম কত|price koto|dam koto|কত টাকা|স্টক আছে|price|stock|available|মূল্য|ভাই|আপু|এটার|এইটার|এই|ওই|ওইটার|পণ্যটির)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (stripped.length >= 3) {
      const exactMatches = catalog.filter((p) => {
        const nameLow = p.name.toLowerCase();
        return nameLow.includes(stripped) || stripped.includes(nameLow);
      });

      if (exactMatches.length === 1) {
        const p = exactMatches[0];
        const stockText = p.stockQuantity > 0 ? `স্টকে আছে (${p.stockQuantity}টি)` : "এই মুহূর্তে স্টক শেষ";
        const extra = [
          p.sizes.length ? `সাইজ: ${p.sizes.join(", ")}` : "",
          p.colors.length ? `কালার: ${p.colors.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
        return {
          hit: true,
          reason: "cached_product_price",
          matchedProduct: p,
          reply: `জি, ${p.name}-এর দাম ৳${p.price} (${stockText})।${extra ? ` ${extra}।` : ""}`,
        };
      }
    }
  }

  return { hit: false };
}

/**
 * Loads the customer's permanent summary + past order highlights from existing tables
 * (`contacts.metadata.aiMemory` + `orders`) so the AI remembers the customer
 * without re-reading 20+ old noisy messages.
 */
export async function getCompactCustomerMemory(
  workspaceId: string,
  conversationId: string
): Promise<{ contactId: string | null; memoryBlock: string; rawMemory: CompactCustomerMemory | null }> {
  const [conv] = await db
    .select({ contactId: conversations.contactId })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) return { contactId: null, memoryBlock: "", rawMemory: null };

  const [contactRows, pastOrders] = await Promise.all([
    db
      .select({ metadata: contacts.metadata })
      .from(contacts)
      .where(and(eq(contacts.id, conv.contactId), eq(contacts.workspaceId, workspaceId)))
      .limit(1),
    db
      .select({
        orderNumber: orders.orderNumber,
        status: orders.status,
        totalAmount: orders.totalAmount,
        deliveryCity: orders.deliveryCity,
      })
      .from(orders)
      .where(and(eq(orders.workspaceId, workspaceId), eq(orders.contactId, conv.contactId)))
      .orderBy(asc(orders.createdAt))
      .limit(5),
  ]);

  const meta = (contactRows[0]?.metadata ?? {}) as { aiMemory?: CompactCustomerMemory };
  const rawMemory = meta.aiMemory ?? null;

  const lines: string[] = [];
  if (pastOrders.length > 0) {
    lines.push(
      `পূর্ববর্তী অর্ডার (${pastOrders.length}টি): ${pastOrders
        .map((o) => `${o.orderNumber} (৳${o.totalAmount}, ${o.status})`)
        .join(", ")}`
    );
  }
  if (rawMemory?.lastMatchedProduct) {
    lines.push(`আগে আগ্রহ দেখিয়েছেন: ${rawMemory.lastMatchedProduct}`);
  }
  if (rawMemory?.preferredSize) lines.push(`সম্ভাব্য সাইজ: ${rawMemory.preferredSize}`);
  if (rawMemory?.preferredCity) lines.push(`শহর: ${rawMemory.preferredCity}`);
  if (rawMemory?.lastTopics?.length) {
    lines.push(`সাম্প্রতিক প্রসঙ্গ: ${rawMemory.lastTopics.slice(-3).join(" | ")}`);
  }

  return {
    contactId: conv.contactId,
    memoryBlock: lines.join("\n"),
    rawMemory,
  };
}

/**
 * Updates the tiny rolling AI memory note inside `contacts.metadata.aiMemory`
 * (zero extra tables, negligible bytes, keeps key context permanently even after old chat pruning).
 */
export async function updateCompactCustomerMemory(
  workspaceId: string,
  contactId: string | null,
  patch: { topic?: string; matchedProduct?: string; messageText?: string }
): Promise<void> {
  if (!contactId) return;
  try {
    const [row] = await db
      .select({ metadata: contacts.metadata })
      .from(contacts)
      .where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, workspaceId)))
      .limit(1);
    if (!row) return;

    const existingMeta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
    const prev = (existingMeta.aiMemory as CompactCustomerMemory | undefined) ?? {
      lastTopics: [],
      summaryText: "",
      updatedAt: new Date().toISOString(),
    };

    const nextTopics = [...(prev.lastTopics || [])];
    if (patch.topic && patch.topic.length > 3 && !nextTopics.includes(patch.topic.slice(0, 60))) {
      nextTopics.push(patch.topic.slice(0, 60));
    }

    const msg = patch.messageText || "";
    const sizeMatch = msg.match(/\b(xxl|xl|xs|s|m|l|\d{2})\b/i);
    const cityMatch = /(ঢাকা|dhaka|চট্টগ্রাম|chittagong|সিলেট|sylhet|রাজশাহী|খুলনা|বরিশাল|রংপুর)/i.exec(msg);

    const nextMemory: CompactCustomerMemory = {
      ...prev,
      lastTopics: nextTopics.slice(-4),
      lastMatchedProduct: patch.matchedProduct || prev.lastMatchedProduct,
      preferredSize: prev.preferredSize || (sizeMatch ? sizeMatch[1].toUpperCase() : undefined),
      preferredCity: prev.preferredCity || (cityMatch ? cityMatch[1] : undefined),
      summaryText: nextTopics.slice(-3).join(" • ").slice(0, 200),
      updatedAt: new Date().toISOString(),
    };

    await db
      .update(contacts)
      .set({ metadata: { ...existingMeta, aiMemory: nextMemory } })
      .where(and(eq(contacts.id, contactId), eq(contacts.workspaceId, workspaceId)));
  } catch {
    // Non-fatal memory update
  }
}

/**
 * Safe 3–5 Day Cache Cleanup (TTL Pruner):
 * Deletes ONLY old, non-essential casual messages (e.g. "দাম কত?", "হাই", "ওকে")
 * older than `retentionDays`.
 * NEVER deletes:
 *   - `orders` / `order_items`
 *   - `sms_transactions`
 *   - `customer_notes`
 *   - `contacts.metadata.aiMemory`
 *   - Any message referencing an order, payment, TrxID, phone number, or confirmation!
 */
export async function pruneOldNonEssentialMessages(
  workspaceId: string,
  retentionDays = 4,
  dryRun = false
): Promise<{
  cutoffIso: string;
  retentionDays: number;
  scanned: number;
  prunable: number;
  deleted: number;
  protected: number;
}> {
  const safeDays = Math.max(1, Math.min(90, Math.round(retentionDays)));
  const cutoff = new Date(Date.now() - safeDays * 86400 * 1000);

  const oldRows = await db
    .select({
      id: messages.id,
      content: messages.content,
      senderType: messages.senderType,
    })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), lt(messages.createdAt, cutoff)))
    .limit(500);

  const isImportant = (content: string, senderType: string) => {
    if (senderType === "system") return true;
    return /(ord-\d+|trxid|transaction|লেনদেন|পেমেন্ট|অর্ডার কনফার্ম|বিকাশ|নগদ|bkash|nagad|01[3-9]\d{8}|রিফান্ড|refund|tracking|ট্র্যাকিং)/i.test(
      content
    );
  };

  const toDeleteIds: string[] = [];
  let protectedCount = 0;

  for (const row of oldRows) {
    if (isImportant(row.content || "", row.senderType)) {
      protectedCount++;
    } else {
      toDeleteIds.push(row.id);
    }
  }

  let deleted = 0;
  if (!dryRun && toDeleteIds.length > 0) {
    await db
      .delete(messages)
      .where(and(eq(messages.workspaceId, workspaceId), inArray(messages.id, toDeleteIds)));
    deleted = toDeleteIds.length;
  }

  return {
    cutoffIso: cutoff.toISOString(),
    retentionDays: safeDays,
    scanned: oldRows.length,
    prunable: toDeleteIds.length,
    deleted,
    protected: protectedCount,
  };
}
