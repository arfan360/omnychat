import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  date,
  jsonb,
  timestamp,
  pgEnum,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { users } from "./schema.auth";

/**
 * Core multi-tenant foundation, re-implemented with Drizzle + Neon
 * Postgres (replacing the earlier Supabase/RLS-based version in
 * supabase/migrations/0001_core_multitenant.sql).
 *
 * IMPORTANT — tenant isolation strategy change:
 * Neon/Drizzle has no equivalent to Supabase's built-in `auth.uid()` +
 * Row Level Security running inside Postgres itself. Without RLS, tenant
 * isolation is NOT enforced by the database — it must be enforced by
 * EVERY query in application code, via lib/auth/tenant.ts's
 * requireWorkspaceRole() choke point (rewritten for Drizzle in this
 * pass). This is a materially different security posture than the RLS
 * version and is called out explicitly in the PDF report: it depends on
 * disciplined code review that no query ever skips the tenant check,
 * whereas RLS fails closed even if application code forgets.
 */

export const workspaceRoleEnum = pgEnum("workspace_role", [
  "owner",
  "admin",
  "agent",
  "viewer",
]);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  businessType: text("business_type").notNull().default("general"),
  plan: text("plan").notNull().default("free"),
  status: text("status").notNull().default("active"),
  defaultLocale: text("default_locale").notNull().default("bn"), // 'bn' | 'en'
  allowAdminApi: boolean("allow_admin_api").notNull().default(false),
  dailyAiQuota: integer("daily_ai_quota").notNull().default(50),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  slugIdx: uniqueIndex("workspaces_slug_idx").on(table.slug),
}));

/**
 * Atomic per-workspace daily usage counter for Admin-shared system API calls.
 * Always queried live from Postgres (never cached) so quota and toggles apply immediately.
 */
export const adminApiDailyUsage = pgTable(
  "admin_api_daily_usage",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    usageDate: date("usage_date").notNull().defaultNow(),
    requestCount: integer("request_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.workspaceId, table.usageDate] }),
  })
);

export const workspaceMembers = pgTable("workspace_members", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: workspaceRoleEnum("role").notNull().default("agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueMembership: uniqueIndex("workspace_members_unique_idx").on(table.workspaceId, table.userId),
  userIdx: index("workspace_members_user_idx").on(table.userId),
  workspaceIdx: index("workspace_members_workspace_idx").on(table.workspaceId),
}));

export const workspaceInvites = pgTable("workspace_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: workspaceRoleEnum("role").notNull().default("agent"),
  invitedBy: uuid("invited_by").references(() => users.id),
  token: uuid("token").defaultRandom().notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const workspacePlatformPermissions = pgTable("workspace_platform_permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  platformKey: text("platform_key").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  grantedByEmail: text("granted_by_email"),
  note: text("note"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueWorkspacePlatform: uniqueIndex("workspace_platform_permissions_unique_idx").on(table.workspaceId, table.platformKey),
  workspaceIdx: index("workspace_platform_permissions_workspace_idx").on(table.workspaceId),
}));

export const platformPermissionRequests = pgTable("platform_permission_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
  requestedByEmail: text("requested_by_email").notNull(),
  platformKey: text("platform_key").notNull(),
  businessDetails: text("business_details"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  adminNote: text("admin_note"),
  decidedByEmail: text("decided_by_email"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("platform_perm_req_workspace_idx").on(table.workspaceId),
  statusIdx: index("platform_perm_req_status_idx").on(table.status),
}));

export const superAdminAuditLogs = pgTable("super_admin_audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorEmail: text("actor_email").notNull(),
  action: text("action").notNull(),
  targetWorkspaceId: uuid("target_workspace_id"),
  targetWorkspaceName: text("target_workspace_name"),
  summary: text("summary").notNull(),
  meta: jsonb("meta").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  createdIdx: index("super_admin_audit_created_idx").on(table.createdAt),
  workspaceIdx: index("super_admin_audit_workspace_idx").on(table.targetWorkspaceId),
}));

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
  platformPermissions: many(workspacePlatformPermissions),
  permissionRequests: many(platformPermissionRequests),
}));

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, { fields: [workspaceMembers.workspaceId], references: [workspaces.id] }),
  user: one(users, { fields: [workspaceMembers.userId], references: [users.id] }),
}));
