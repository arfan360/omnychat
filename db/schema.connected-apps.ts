import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  jsonb,
  integer,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";
import { conversations } from "./schema.channels";
import { users } from "./schema.auth";

export const connectedApps = pgTable("connected_apps", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  appType: text("app_type").notNull(), // ecommerce | rahmania_institute | education | quran | universal
  displayName: text("display_name").notNull(),
  baseUrl: text("base_url"),
  authType: text("auth_type").notNull().default("api_key"), // api_key | oauth2 | signed_webhook
  encryptedCredentials: text("encrypted_credentials"),
  credentialsIv: text("credentials_iv"),
  credentialsTag: text("credentials_tag"),
  status: text("status").notNull().default("disconnected"), // disconnected | connected | error
  lastError: text("last_error"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("connected_apps_workspace_idx").on(table.workspaceId),
}));

/** Granted scopes per connected app — checked on every tool call, see lib/ai/tools/registry.ts */
export const connectedAppPermissions = pgTable("connected_app_permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectedAppId: uuid("connected_app_id").notNull().references(() => connectedApps.id, { onDelete: "cascade" }),
  scope: text("scope").notNull(), // products.read, inventory.read, orders.create, salary.read, ...
  granted: boolean("granted").notNull().default(false),
  requiresApproval: boolean("requires_approval").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueScope: uniqueIndex("connected_app_permissions_unique_idx").on(table.connectedAppId, table.scope),
  appIdx: index("connected_app_permissions_app_idx").on(table.connectedAppId),
}));

/** Admin-configured tool definitions for the universal REST connector (Phase 5). */
export const universalConnectorTools = pgTable("universal_connector_tools", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectedAppId: uuid("connected_app_id").notNull().references(() => connectedApps.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  httpMethod: text("http_method").notNull().default("GET"),
  endpointPath: text("endpoint_path").notNull(), // e.g. '/api/products/{id}'
  requiredScope: text("required_scope").notNull(),
  requestTemplate: jsonb("request_template").notNull().default({}),
  responseMapping: jsonb("response_mapping").notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueTool: uniqueIndex("universal_connector_tools_unique_idx").on(table.connectedAppId, table.toolName),
  appIdx: index("universal_connector_tools_app_idx").on(table.connectedAppId),
}));

/** Full audit trail of every tool call attempt, success or failure. */
export const toolCallAudit = pgTable("tool_call_audit", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  connectedAppId: uuid("connected_app_id").references(() => connectedApps.id, { onDelete: "set null" }),
  toolName: text("tool_name").notNull(),
  requestedScope: text("requested_scope").notNull(),
  permissionCheckPassed: boolean("permission_check_passed").notNull(),
  tenantCheckPassed: boolean("tenant_check_passed").notNull(),
  httpStatus: integer("http_status"),
  succeeded: boolean("succeeded").notNull().default(false),
  errorMessage: text("error_message"),
  requestSummary: jsonb("request_summary").notNull().default({}), // secrets redacted before insert
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("tool_call_audit_workspace_idx").on(table.workspaceId, table.createdAt),
}));

export const approvalStatusEnum = pgEnum("approval_status", ["pending", "approved", "rejected", "expired"]);

export const pendingAiActions = pgTable("pending_ai_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  connectedAppId: uuid("connected_app_id").references(() => connectedApps.id, { onDelete: "set null" }),
  toolName: text("tool_name").notNull(),
  requestedScope: text("requested_scope").notNull(),
  actionSummary: text("action_summary").notNull(), // e.g. "Refund ৳50,000 for order #10293"
  payload: jsonb("payload").notNull().default({}),
  status: approvalStatusEnum("status").notNull().default("pending"),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => ({
  workspaceIdx: index("pending_ai_actions_workspace_idx").on(table.workspaceId, table.status),
}));
