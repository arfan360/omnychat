import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  jsonb,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";
import { conversations } from "./schema.channels";
import { orders, products } from "./schema.ecommerce";
import { aiAgents } from "./schema.ai";
import { users } from "./schema.auth";

/**
 * Omnichat v4 Schema — Phase 2 & Phase 3 tables.
 * Matches db/migrations/manual/0009_required_fixes_and_optional_phase2.sql
 * and 0010_phase3_tables.sql identically.
 */

// ─── 1. Cross-Channel Customer Profiles ──────────────────────────────────────
export const customerProfiles = pgTable("customer_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  primaryPhone: text("primary_phone"),
  displayName: text("display_name"),
  genderHint: text("gender_hint").notNull().default("unknown"), // male | female | unknown
  memorySummary: text("memory_summary"),
  loyaltyPoints: integer("loyalty_points").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("customer_profiles_ws_idx").on(t.workspaceId),
  phoneIdx: index("customer_profiles_phone_idx").on(t.workspaceId, t.primaryPhone),
}));

// ─── 2. Support Tickets (Complaints / Refunds / Escalations) ─────────────────
export const supportTickets = pgTable("support_tickets", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  subject: text("subject").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("open"), // open | in_progress | resolved
  priority: text("priority").notNull().default("normal"), // low | normal | high | urgent
  assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, { onDelete: "set null" }),
  slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("support_tickets_ws_idx").on(t.workspaceId, t.status),
}));

// ─── 3. Self-Service Return / Exchange Requests ──────────────────────────────
export const returnRequests = pgTable("return_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  requestType: text("request_type").notNull().default("exchange"), // return | exchange | refund
  reason: text("reason").notNull(),
  requestedSize: text("requested_size"),
  photoUrls: text("photo_urls").array().notNull().default([]),
  status: text("status").notNull().default("pending"), // pending | approved | rejected | completed
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("return_requests_ws_idx").on(t.workspaceId, t.status),
}));

// ─── 4. Verified Photo Reviews ───────────────────────────────────────────────
export const productReviews = pgTable("product_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  customerName: text("customer_name"),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  photoUrls: text("photo_urls").array().notNull().default([]),
  isVerified: boolean("is_verified").notNull().default(false),
  isApproved: boolean("is_approved").notNull().default(false),
  rewardPointsAwarded: integer("reward_points_awarded").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("product_reviews_ws_idx").on(t.workspaceId),
}));

// ─── 5. Loyalty Points Ledger ────────────────────────────────────────────────
export const loyaltyLedger = pgTable("loyalty_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  customerProfileId: uuid("customer_profile_id").references(() => customerProfiles.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  pointsDelta: integer("points_delta").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 6. Fraud Check Cache (24h TTL across internal + courier APIs) ───────────
export const fraudCheckCache = pgTable("fraud_check_cache", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  phone: text("phone").notNull(),
  providerData: jsonb("provider_data").notNull().default({}),
  totalOrders: integer("total_orders").notNull().default(0),
  deliveredCount: integer("delivered_count").notNull().default(0),
  returnedCount: integer("returned_count").notNull().default(0),
  cancelledCount: integer("cancelled_count").notNull().default(0),
  riskScore: integer("risk_score").notNull().default(20),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsPhoneUniq: uniqueIndex("fraud_check_cache_ws_phone_idx").on(t.workspaceId, t.phone),
}));

// ─── 7. Daily Ad Spend (Net Profit Tracker) ──────────────────────────────────
export const adSpendDaily = pgTable("ad_spend_daily", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  spendDate: date("spend_date").notNull(),
  platform: text("platform").notNull().default("facebook"), // facebook | tiktok | google
  amountBdt: numeric("amount_bdt", { precision: 12, scale: 2 }).notNull().default("0"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsDateUniq: uniqueIndex("ad_spend_daily_ws_date_plat_idx").on(t.workspaceId, t.spendDate, t.platform),
}));

// ─── 8. In-App Notifications ─────────────────────────────────────────────────
export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // assign | high_risk_order | ticket | low_stock | snooze_due
  title: text("title").notNull(),
  body: text("body"),
  linkUrl: text("link_url"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsUserIdx: index("notifications_ws_user_idx").on(t.workspaceId, t.userId, t.isRead),
}));

// ─── 9. Unanswered Questions (Agent Desk) ────────────────────────────────────
export const unansweredQuestions = pgTable("unanswered_questions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  questionText: text("question_text").notNull(),
  askCount: integer("ask_count").notNull().default(1),
  resolved: boolean("resolved").notNull().default(false),
  lastAskedAt: timestamp("last_asked_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 10. Agent Instruction Versions (Agent Desk Approve / Rollback) ──────────
export const agentInstructionVersions = pgTable("agent_instruction_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  instructionText: text("instruction_text").notNull(),
  previewResult: jsonb("preview_result"),
  status: text("status").notNull().default("draft"), // draft | approved | rolled_back
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 11. Area-Based Courier Success Stats ────────────────────────────────────
export const courierAreaStats = pgTable("courier_area_stats", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  areaName: text("area_name").notNull(),
  courierName: text("courier_name").notNull(), // pathao | steadfast | redx
  totalShipped: integer("total_shipped").notNull().default(0),
  deliveredCount: integer("delivered_count").notNull().default(0),
  returnedCount: integer("returned_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsAreaCourierUniq: uniqueIndex("courier_area_stats_uniq_idx").on(t.workspaceId, t.areaName, t.courierName),
}));

// ─── 12. Suppliers & Restock Alerts (Phase 3) ────────────────────────────────
export const suppliers = pgTable("suppliers", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const restockAlerts = pgTable("restock_alerts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
  supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  productName: text("product_name").notNull(),
  currentStock: integer("current_stock").notNull().default(0),
  suggestedQty: integer("suggested_qty").notNull().default(20),
  status: text("status").notNull().default("open"), // open | ordered | received
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 13. Facebook Live Commerce Sessions ─────────────────────────────────────
export const liveCommerceSessions = pgTable("live_commerce_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  fbPostId: text("fb_post_id"),
  triggerKeyword: text("trigger_keyword").notNull().default("sold"),
  productCodeMap: jsonb("product_code_map").notNull().default({}), // { "A1": productId }
  isActive: boolean("is_active").notNull().default(true),
  ordersCreatedCount: integer("orders_created_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 14. B2B Resellers & Commission Ledger (Phase 3) ─────────────────────────
export const resellers = pgTable("resellers", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  commissionPercent: numeric("commission_percent", { precision: 5, scale: 2 }).notNull().default("10.00"),
  totalEarnedBdt: numeric("total_earned_bdt", { precision: 12, scale: 2 }).notNull().default("0"),
  totalPaidBdt: numeric("total_paid_bdt", { precision: 12, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("active"), // active | suspended
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 15. Service Business Bookings / Appointments (Phase 3) ──────────────────
export const serviceBookings = pgTable("service_bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  serviceName: text("service_name").notNull(),
  bookingAt: timestamp("booking_at", { withTimezone: true }).notNull(),
  advanceAmountBdt: numeric("advance_amount_bdt", { precision: 10, scale: 2 }).notNull().default("0"),
  trxId: text("trx_id"),
  status: text("status").notNull().default("confirmed"), // pending | confirmed | completed | cancelled
  reminderSent: boolean("reminder_sent").notNull().default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── 16. In-App Feature Requests (Phase 3) ───────────────────────────────────
export const featureRequests = pgTable("feature_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull().default("feature"), // feature | bug | integration | ui
  status: text("status").notNull().default("submitted"), // submitted | planned | in_progress | done
  votesCount: integer("votes_count").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
