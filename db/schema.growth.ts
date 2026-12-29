import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";

/**
 * Dynamic SaaS Subscription Plans — stored in DB (never hardcoded per tenant).
 */
export const subscriptionPlans = pgTable("subscription_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull(), // free | pro | enterprise
  name: text("name").notNull(),
  priceBdt: numeric("price_bdt", { precision: 10, scale: 2 }).notNull().default("0"),
  monthlyMessagesLimit: integer("monthly_messages_limit").notNull().default(500),
  monthlyCallsLimit: integer("monthly_calls_limit").notNull().default(30),
  maxChannels: integer("max_channels").notNull().default(2),
  maxAgents: integer("max_agents").notNull().default(1),
  description: text("description").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
}, (table) => ({
  slugIdx: uniqueIndex("subscription_plans_slug_idx").on(table.slug),
}));

/**
 * Workspace Subscription Payment & Upgrade Requests.
 * Supports bKash / Nagad / Rocket / Bank / SSLCommerz / Stripe with idempotency protection.
 */
export const subscriptionPayments = pgTable("subscription_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  requestedByEmail: text("requested_by_email").notNull(),
  planSlug: text("plan_slug").notNull(),
  amountBdt: numeric("amount_bdt", { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text("payment_method").notNull().default("bkash"), // bkash | nagad | rocket | bank | sslcommerz | stripe
  senderNumber: text("sender_number"),
  trxId: text("trx_id").notNull(),
  receiptDataUrl: text("receipt_data_url"),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  requestedTokens: integer("requested_tokens"),
  adminNote: text("admin_note"),
  decidedByEmail: text("decided_by_email"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueIdempotency: uniqueIndex("subscription_payments_idempotency_idx").on(table.idempotencyKey),
  workspaceIdx: index("subscription_payments_workspace_idx").on(table.workspaceId),
  statusIdx: index("subscription_payments_status_idx").on(table.status),
}));

/**
 * Quick Canned Replies / Macros for faster human support in the inbox.
 */
export const cannedReplies = pgTable("canned_replies", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  shortcut: text("shortcut").notNull(), // e.g. "delivery", "payment", "greeting"
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("canned_replies_workspace_idx").on(table.workspaceId),
  uniqueShortcut: uniqueIndex("canned_replies_ws_shortcut_idx").on(table.workspaceId, table.shortcut),
}));

/**
 * Automation Rules: Comment-to-DM, Keyword Auto-Replies, and Follow-Up / Abandoned Order Flows.
 */
export const automationRules = pgTable("automation_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  channelType: text("channel_type").notNull().default("all"), // all | facebook | instagram | whatsapp | telegram | website_chat
  triggerType: text("trigger_type").notNull().default("comment_keyword"), // comment_keyword | message_keyword | abandoned_order | follow_up
  triggerKeyword: text("trigger_keyword"), // e.g. "price,দাম,pp"
  replyTemplate: text("reply_template").notNull(),
  delayMinutes: integer("delay_minutes").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  hitCount: integer("hit_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("automation_rules_workspace_idx").on(table.workspaceId),
}));

/**
 * White-label widget & customer-facing branding per workspace.
 */
export const workspaceBranding = pgTable("workspace_branding", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  brandName: text("brand_name").notNull().default("Omnichat"),
  primaryColor: text("primary_color").notNull().default("#0f172a"),
  logoUrl: text("logo_url"),
  welcomeMessage: text("welcome_message").notNull().default("আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?"),
  widgetPosition: text("widget_position").notNull().default("bottom-right"), // bottom-right | bottom-left
  showPoweredBy: boolean("show_powered_by").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueWorkspace: uniqueIndex("workspace_branding_ws_idx").on(table.workspaceId),
}));

/**
 * Global Super-Admin-controlled Pay-Per-Reply Metering Configuration.
 * Single row (`id = 'default'`) so the owner can toggle ON/OFF and customize
 * every poisha rate live without redeploying.
 */
export const platformBillingConfig = pgTable("platform_billing_config", {
  id: text("id").primaryKey().default("default"),
  meteringEnabled: boolean("metering_enabled").notNull().default(false),
  billingMode: text("billing_mode").notNull().default("hybrid"), // payg | hybrid | subscription
  zeroTokenRateBdt: numeric("zero_token_rate_bdt", { precision: 10, scale: 4 }).notNull().default("0.0000"),
  fastRateBdt: numeric("fast_rate_bdt", { precision: 10, scale: 4 }).notNull().default("0.0500"),
  balancedRateBdt: numeric("balanced_rate_bdt", { precision: 10, scale: 4 }).notNull().default("0.1000"),
  powerRateBdt: numeric("power_rate_bdt", { precision: 10, scale: 4 }).notNull().default("0.2000"),
  voiceCallRatePerMinBdt: numeric("voice_call_rate_per_min_bdt", { precision: 10, scale: 4 }).notNull().default("1.0000"),
  freeStarterCreditBdt: numeric("free_starter_credit_bdt", { precision: 12, scale: 2 }).notNull().default("20.00"),
  chargeWhenOwnKey: boolean("charge_when_own_key").notNull().default(false),
  blockWhenZero: boolean("block_when_zero").notNull().default(false),
  manualBkashNumber: text("manual_bkash_number").notNull().default(""),
  manualNagadNumber: text("manual_nagad_number").notNull().default(""),
  manualRocketNumber: text("manual_rocket_number").notNull().default(""),
  manualBankInfo: text("manual_bank_info").notNull().default(""),
  manualPaymentNote: text("manual_payment_note").notNull().default(""),
  tokenSystemEnabled: boolean("token_system_enabled").notNull().default(false),
  tokensPerMessage: integer("tokens_per_message").notNull().default(1),
  starterTokens: integer("starter_tokens").notNull().default(1000),
  tokensPerBdt: integer("tokens_per_bdt").notNull().default(10),
  updatedByEmail: text("updated_by_email"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-workspace prepaid wallet for Pay-Per-Reply metering.
 * Supports Super Admin per-store ON/OFF override and custom rate multiplier.
 */
export const workspaceWallets = pgTable("workspace_wallets", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  balanceBdt: numeric("balance_bdt", { precision: 12, scale: 4 }).notNull().default("20.0000"),
  totalSpentBdt: numeric("total_spent_bdt", { precision: 12, scale: 4 }).notNull().default("0.0000"),
  totalTopupBdt: numeric("total_topup_bdt", { precision: 12, scale: 4 }).notNull().default("20.0000"),
  meteringOverride: text("metering_override").notNull().default("inherit"), // inherit | on | off
  customRateMultiplier: numeric("custom_rate_multiplier", { precision: 6, scale: 2 }).notNull().default("1.00"),
  tokenSystemOverride: text("token_system_override").notNull().default("inherit"), // inherit | on | off
  customTokensPerMessage: integer("custom_tokens_per_message"), // null = global default
  tokenBalance: integer("token_balance").notNull().default(1000),
  totalTokensGranted: integer("total_tokens_granted").notNull().default(1000),
  totalTokensUsed: integer("total_tokens_used").notNull().default(0),
  tokenPaused: boolean("token_paused").notNull().default(false),
  tokenPausedReason: text("token_paused_reason"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Append-only usage & wallet ledger — every AI reply charge, 0-token saving,
 * starter credit, top-up, and admin adjustment is recorded transparently.
 */
export const usageLedger = pgTable("usage_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id"),
  entryType: text("entry_type").notNull(), // ai_reply | zero_token | topup | admin_adjust | starter_credit | voice_call
  channelType: text("channel_type").notNull().default("chat"),
  tier: text("tier").notNull().default("balanced"), // zero_token | fast | balanced | power | topup | credit
  provider: text("provider"),
  model: text("model"),
  amountBdt: numeric("amount_bdt", { precision: 12, scale: 4 }).notNull(),
  balanceAfterBdt: numeric("balance_after_bdt", { precision: 12, scale: 4 }).notNull(),
  note: text("note").notNull().default(""),
  idempotencyKey: text("idempotency_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("usage_ledger_workspace_idx").on(table.workspaceId),
  createdIdx: index("usage_ledger_created_idx").on(table.createdAt),
  uniqueIdempotency: uniqueIndex("usage_ledger_idempotency_idx").on(table.idempotencyKey),
}));
