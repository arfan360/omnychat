import {
  pgTable,
  uuid,
  text,
  timestamp,
  pgEnum,
  uniqueIndex,
  index,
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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  slugIdx: uniqueIndex("workspaces_slug_idx").on(table.slug),
}));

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

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
}));

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, { fields: [workspaceMembers.workspaceId], references: [workspaces.id] }),
  user: one(users, { fields: [workspaceMembers.userId], references: [users.id] }),
}));
