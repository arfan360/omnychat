import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  jsonb,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./schema.core";
import { users } from "./schema.auth";

export const channels = pgTable("channels", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  channelType: text("channel_type").notNull(), // facebook | messenger | whatsapp | instagram | sms | telegram | email | website
  displayName: text("display_name").notNull(),
  externalAccountId: text("external_account_id"), // e.g. Facebook Page ID
  encryptedCredentials: text("encrypted_credentials"),
  credentialsIv: text("credentials_iv"),
  credentialsTag: text("credentials_tag"),
  status: text("status").notNull().default("disconnected"), // disconnected | connected | error
  lastError: text("last_error"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  aiReplyEnabled: boolean("ai_reply_enabled").notNull().default(true),
  humanHandoffEnabled: boolean("human_handoff_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("channels_workspace_idx").on(table.workspaceId),
  uniqueExternal: uniqueIndex("channels_unique_external_idx").on(
    table.workspaceId, table.channelType, table.externalAccountId
  ),
}));

export const contacts = pgTable("contacts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "set null" }),
  externalContactId: text("external_contact_id").notNull(), // PSID / phone / handle
  displayName: text("display_name"),
  avatarUrl: text("avatar_url"), // Cloudinary secure_url once media pipeline is wired
  tags: text("tags").array().notNull().default([]),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("contacts_workspace_idx").on(table.workspaceId),
  uniqueContact: uniqueIndex("contacts_unique_idx").on(
    table.workspaceId, table.channelId, table.externalContactId
  ),
}));

export const conversationStatusEnum = pgEnum("conversation_status", ["open", "pending", "resolved"]);
export const conversationModeEnum = pgEnum("conversation_mode", ["ai", "human", "ai_and_human", "paused"]);

export const conversations = pgTable("conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  status: conversationStatusEnum("status").notNull().default("open"),
  mode: conversationModeEnum("mode").notNull().default("ai"),
  assignedAgentUserId: uuid("assigned_agent_user_id").references(() => users.id),
  snoozeUntil: timestamp("snooze_until", { withTimezone: true }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("conversations_workspace_idx").on(table.workspaceId),
  statusIdx: index("conversations_workspace_status_idx").on(table.workspaceId, table.status),
  lastMsgIdx: index("conversations_last_message_idx").on(table.workspaceId, table.lastMessageAt),
  snoozeIdx: index("conversations_snooze_idx").on(table.workspaceId, table.snoozeUntil),
}));

export const senderTypeEnum = pgEnum("sender_type", ["customer", "ai", "human", "system"]);

export const messages = pgTable("messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  senderType: senderTypeEnum("sender_type").notNull(),
  senderUserId: uuid("sender_user_id").references(() => users.id),
  content: text("content").notNull(),
  attachments: jsonb("attachments").notNull().default([]), // Cloudinary media refs: [{public_id, secure_url, resource_type}]
  externalMessageId: text("external_message_id"),
  deliveryStatus: text("delivery_status").notNull().default("sent"), // queued | sent | delivered | failed
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  conversationIdx: index("messages_conversation_idx").on(table.conversationId, table.createdAt),
  workspaceIdx: index("messages_workspace_idx").on(table.workspaceId),
}));

export const aiActivityLog = pgTable("ai_activity_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  actionLabel: text("action_label").notNull(), // customer-safe summary, e.g. "Checked product inventory"
  toolName: text("tool_name"),
  status: text("status").notNull().default("success"), // success | failed | needs_approval
  detail: jsonb("detail").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_activity_log_workspace_idx").on(table.workspaceId),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  channel: one(channels, { fields: [conversations.channelId], references: [channels.id] }),
  contact: one(contacts, { fields: [conversations.contactId], references: [contacts.id] }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
}));
