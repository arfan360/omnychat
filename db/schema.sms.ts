import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  bigint,
  numeric,
  jsonb,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./schema.core";

/**
 * SMS Accounting Feature — বিক্রয় ও হিসাব
 *
 * Extension of the existing Omnichat platform. Follows the EXACT same
 * patterns as db/schema.voice.ts:
 *  - tenant-scoped with workspaceId FK to workspaces
 *  - no new auth / no Supabase / no replacement of existing schema
 *  - imported into db/index.ts alongside all other schemas
 *
 * Read AGENT.md §11 before modifying this file.
 */

// ─── Enums ────────────────────────────────────────────────────────────────────

export const smsTransactionTypeEnum = pgEnum("sms_transaction_type", [
  "SALE",
  "PAYMENT",
  "RETURN",
  "CANCEL",
  "DUE",
  "DELIVERY",
  "ORDER",
  "EXPENSE",
  "OTHER",
  "PERSONAL",
  "UNKNOWN",
]);

export const smsDirectionEnum = pgEnum("sms_direction", ["INBOX", "SENT"]);

export const smsConfidenceEnum = pgEnum("sms_confidence", [
  "HIGH",   // ≥ 0.80 → auto-confirmed
  "MEDIUM", // 0.50–0.79 → created but flagged for review
  "LOW",    // < 0.50 → Review Queue, not yet saved as transaction
]);

export const smsTransactionStatusEnum = pgEnum("sms_transaction_status", [
  "confirmed",   // saved automatically (HIGH confidence)
  "needs_review", // MEDIUM confidence — user should verify
  "approved",    // user approved from Review Queue
  "rejected",    // user rejected from Review Queue
  "ignored",     // user explicitly ignored
]);

export const smsImportStatusEnum = pgEnum("sms_import_status", [
  "pending",
  "running",
  "paused",
  "completed",
  "failed",
]);

// ─── Tables ───────────────────────────────────────────────────────────────────

/**
 * Tracks each bulk SMS import job.
 * last_processed_timestamp is used as a checkpoint/resume cursor:
 * the Android app stores the Android DATE (milliseconds since epoch)
 * of the last SMS it successfully submitted. On restart, it queries
 * the SMS ContentProvider with date > last_processed_timestamp.
 */
export const smsImportSessions = pgTable("sms_import_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  deviceId: text("device_id"),                     // Android device identifier
  status: smsImportStatusEnum("status").notNull().default("pending"),
  totalFound: integer("total_found").notNull().default(0),
  totalProcessed: integer("total_processed").notNull().default(0),
  businessSmsFound: integer("business_sms_found").notNull().default(0),
  salesFound: integer("sales_found").notNull().default(0),
  paymentsFound: integer("payments_found").notNull().default(0),
  returnsFound: integer("returns_found").notNull().default(0),
  needsReviewCount: integer("needs_review_count").notNull().default(0),
  ignoredCount: integer("ignored_count").notNull().default(0),
  // Checkpoint: millisecond timestamp of last processed SMS (Android DATE column)
  lastProcessedTimestamp: bigint("last_processed_timestamp", { mode: "number" }),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("sms_import_sessions_workspace_idx").on(table.workspaceId),
}));

/**
 * The core parsed business transaction record.
 *
 * Fields that cannot be determined from the SMS are left NULL —
 * we never fabricate amounts, customers, or quantities.
 *
 * confidenceScore: 0.00–1.00 decimal
 * totalAmount / paidAmount / dueAmount: stored as text to avoid floating-point
 * rounding for Bangladeshi Taka values (use numeric in SQL).
 */
export const smsTransactions = pgTable("sms_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  importSessionId: uuid("import_session_id").references(() => smsImportSessions.id, { onDelete: "set null" }),

  // Classification
  transactionType: smsTransactionTypeEnum("transaction_type").notNull(),
  direction: smsDirectionEnum("direction").notNull(),
  confidence: smsConfidenceEnum("confidence").notNull(),
  confidenceScore: numeric("confidence_score", { precision: 4, scale: 2 }),
  status: smsTransactionStatusEnum("status").notNull().default("confirmed"),
  needsReview: boolean("needs_review").notNull().default(false),

  // Financial fields — NULL if SMS didn't contain them
  totalAmount: numeric("total_amount", { precision: 14, scale: 2 }),
  paidAmount: numeric("paid_amount", { precision: 14, scale: 2 }),
  dueAmount: numeric("due_amount", { precision: 14, scale: 2 }),
  returnAmount: numeric("return_amount", { precision: 14, scale: 2 }),

  // Item fields — NULL if SMS didn't contain them
  customerName: text("customer_name"),       // e.g. "Rahim Store"
  productName: text("product_name"),         // e.g. "Product A"
  quantity: integer("quantity"),             // e.g. 25
  unitPrice: numeric("unit_price", { precision: 14, scale: 2 }),

  // Notes
  notes: text("notes"),
  rawParseResult: jsonb("raw_parse_result").notNull().default({}),

  // The SMS date (from the SMS ContentProvider, not our server time)
  smsDate: timestamp("sms_date", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("sms_transactions_workspace_idx").on(table.workspaceId),
  workspaceDateIdx: index("sms_transactions_workspace_date_idx").on(table.workspaceId, table.smsDate),
  workspaceTypeIdx: index("sms_transactions_workspace_type_idx").on(table.workspaceId, table.transactionType),
  workspaceCustomerIdx: index("sms_transactions_workspace_customer_idx").on(table.workspaceId, table.customerName),
  workspaceReviewIdx: index("sms_transactions_review_idx").on(table.workspaceId, table.needsReview),
}));

/**
 * Links a transaction to its source SMS for full traceability.
 * The sms_fingerprint (SHA-256 of sender+receiver+timestamp+normalizedBody)
 * has a UNIQUE constraint to prevent duplicate imports of the same SMS.
 *
 * Raw body is stored ONLY for business SMS that passed the classifier.
 * Personal SMS bodies are never stored here.
 */
export const smsTransactionSources = pgTable("sms_transaction_sources", {
  id: uuid("id").defaultRandom().primaryKey(),
  transactionId: uuid("transaction_id").notNull().references(() => smsTransactions.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),

  // Duplicate protection fingerprint
  smsFingerprint: text("sms_fingerprint").notNull(),

  // Original SMS metadata
  direction: smsDirectionEnum("direction").notNull(),
  sender: text("sender"),     // phone number or sender name
  receiver: text("receiver"), // phone number
  smsTimestamp: bigint("sms_timestamp", { mode: "number" }), // Android DATE ms
  smsBody: text("sms_body").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueFingerprint: uniqueIndex("sms_transaction_sources_fingerprint_idx").on(table.smsFingerprint),
  transactionIdx: index("sms_transaction_sources_transaction_idx").on(table.transactionId),
  workspaceIdx: index("sms_transaction_sources_workspace_idx").on(table.workspaceId),
}));

/**
 * Learned parser rules saved when a user manually corrects an UNKNOWN SMS.
 * The pattern field is a JSON structure describing what token/regex to look
 * for and what field it maps to. The primary parser reads these before
 * falling back to its built-in rules.
 */
export const smsParserRules = pgTable("sms_parser_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  senderPattern: text("sender_pattern"),          // regex or literal sender to match
  bodyPattern: text("body_pattern").notNull(),    // regex pattern for body matching
  transactionType: smsTransactionTypeEnum("transaction_type").notNull(),
  fieldMappings: jsonb("field_mappings").notNull().default({}), // { amount: "group1", customer: "group2", ... }
  exampleSmsBody: text("example_sms_body"),       // the SMS that triggered this rule
  hitCount: integer("hit_count").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("sms_parser_rules_workspace_idx").on(table.workspaceId),
}));

/**
 * Per-workspace SMS filter configuration.
 * Trusted senders (phone numbers or alphanumeric sender names)
 * and business keywords (Bangla + English).
 *
 * Stored as jsonb arrays for flexibility; the parser reads from this
 * at the start of each batch.
 */
export const smsFilterConfig = pgTable("sms_filter_config", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  // Arrays of trusted sender phone numbers / alphanumeric sender names
  trustedSenders: jsonb("trusted_senders").notNull().default([]),
  // Extra business keywords beyond the built-in list
  customKeywords: jsonb("custom_keywords").notNull().default([]),
  // Phone numbers to always ignore (personal contacts)
  ignoredSenders: jsonb("ignored_senders").notNull().default([]),
  // Minimum confidence threshold for auto-confirmation (0.0–1.0)
  autoConfirmThreshold: numeric("auto_confirm_threshold", { precision: 3, scale: 2 }).notNull().default("0.80"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueWorkspace: uniqueIndex("sms_filter_config_workspace_idx").on(table.workspaceId),
}));

// ─── Relations ────────────────────────────────────────────────────────────────

export const smsImportSessionsRelations = relations(smsImportSessions, ({ many }) => ({
  transactions: many(smsTransactions),
}));

export const smsTransactionsRelations = relations(smsTransactions, ({ one, many }) => ({
  importSession: one(smsImportSessions, {
    fields: [smsTransactions.importSessionId],
    references: [smsImportSessions.id],
  }),
  sources: many(smsTransactionSources),
}));

export const smsTransactionSourcesRelations = relations(smsTransactionSources, ({ one }) => ({
  transaction: one(smsTransactions, {
    fields: [smsTransactionSources.transactionId],
    references: [smsTransactions.id],
  }),
}));
