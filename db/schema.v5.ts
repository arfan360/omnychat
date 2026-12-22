import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";
import { orders } from "./schema.ecommerce";
import { resellers } from "./schema.v4";
import { users } from "./schema.auth";

/**
 * Omnichat v5 Schema — Reseller Escrow + Social Hub + Video Studio + Web Builder.
 * Mirrors db/migrations/manual/0011_v5_escrow_and_studios.sql exactly.
 */

export const resellerEscrowLedger = pgTable("reseller_escrow_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  resellerId: uuid("reseller_id").notNull().references(() => resellers.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  orderNumber: text("order_number"),
  orderAmountBdt: numeric("order_amount_bdt", { precision: 12, scale: 2 }).notNull().default("0"),
  commissionPercent: numeric("commission_percent", { precision: 5, scale: 2 }).notNull().default("0"),
  commissionAmountBdt: numeric("commission_amount_bdt", { precision: 12, scale: 2 }).notNull().default("0"),
  escrowStatus: text("escrow_status").notNull().default("held"), // held | released | reversed | settled
  payoutReference: text("payout_reference"),
  note: text("note"),
  heldAt: timestamp("held_at", { withTimezone: true }).notNull().defaultNow(),
  releasedAt: timestamp("released_at", { withTimezone: true }),
  settledAt: timestamp("settled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsStatusIdx: index("reseller_escrow_ws_status_idx").on(t.workspaceId, t.escrowStatus),
  resellerIdx: index("reseller_escrow_reseller_idx").on(t.workspaceId, t.resellerId),
}));

export const socialAccounts = pgTable("social_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  accountName: text("account_name").notNull(),
  externalAccountId: text("external_account_id").notNull(),
  status: text("status").notNull().default("pending"),
  scopes: text("scopes").array().notNull().default([]),
  encryptedToken: text("encrypted_token"),
  tokenIv: text("token_iv"),
  tokenTag: text("token_tag"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("social_accounts_ws_idx").on(t.workspaceId, t.platform),
  uniq: uniqueIndex("social_accounts_workspace_id_platform_external_account_id_key").on(
    t.workspaceId,
    t.platform,
    t.externalAccountId
  ),
}));

export const scheduledPosts = pgTable("scheduled_posts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title"),
  caption: text("caption").notNull(),
  mediaUrls: text("media_urls").array().notNull().default([]),
  platforms: text("platforms").array().notNull().default([]),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  publishStatus: text("publish_status").notNull().default("draft"), // draft | scheduled | published | failed
  lastError: text("last_error"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsSchedIdx: index("scheduled_posts_ws_sched_idx").on(t.workspaceId, t.publishStatus, t.scheduledAt),
}));

export const videoJobs = pgTable("video_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  jobType: text("job_type").notNull().default("auto_clip"), // auto_clip | subtitle | seo_package | trim_merge
  platform: text("platform").notNull().default("youtube"),
  aspectRatio: text("aspect_ratio").notNull().default("9:16"),
  subtitleLang: text("subtitle_lang").notNull().default("bn"),
  sourceUrl: text("source_url"),
  outputUrl: text("output_url"),
  durationSec: integer("duration_sec").notNull().default(0),
  creditCostBdt: numeric("credit_cost_bdt", { precision: 10, scale: 2 }).notNull().default("0"),
  scriptAndSeo: jsonb("script_and_seo").notNull().default({}),
  status: text("status").notNull().default("queued"), // queued | ready_draft | processing | completed | failed
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsStatusIdx: index("video_jobs_ws_status_idx").on(t.workspaceId, t.status, t.createdAt),
}));

export const webProjects = pgTable("web_projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  prompt: text("prompt"),
  customDomain: text("custom_domain"),
  htmlCode: text("html_code").notNull(),
  filesJson: jsonb("files_json").notNull().default({}),
  catalogSynced: boolean("catalog_synced").notNull().default(true),
  tokenCostBdt: numeric("token_cost_bdt", { precision: 10, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("draft"), // draft | published
  deployedUrl: text("deployed_url"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  wsIdx: index("web_projects_ws_idx").on(t.workspaceId, t.updatedAt),
  wsSlugUniq: uniqueIndex("web_projects_workspace_id_slug_key").on(t.workspaceId, t.slug),
}));
