import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./schema.core";
import { users } from "./schema.auth";

export const aiAgents = pgTable("ai_agents", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull().default("Assistant"),
  personality: text("personality").notNull().default("friendly"),
  languageMode: text("language_mode").notNull().default("auto"), // auto | bn | en | banglish
  responseLength: text("response_length").notNull().default("concise"),
  allowUpsell: boolean("allow_upsell").notNull().default(true),
  allowActions: boolean("allow_actions").notNull().default(false),
  unknownAnswerPolicy: text("unknown_answer_policy").notNull().default("admit_unknown"),
  systemInstructions: text("system_instructions"),
  isActive: boolean("is_active").notNull().default(true),
  // --- Voice fields added for the AI Voice Agent module. Extending this
  // existing table rather than creating a parallel "voice agent" entity,
  // per the instruction not to duplicate existing structures — a
  // workspace's single AI agent now also carries its voice persona.
  greeting: text("greeting"), // spoken/typed opener, e.g. "Hi, thanks for calling ElectroMart, how can I help?"
  voiceId: text("voice_id"), // provider-specific TTS voice identifier, e.g. an ElevenLabs voice ID — null uses the browser's default SpeechSynthesis voice for the MVP
  businessHours: text("business_hours"), // free-text for MVP, e.g. "Sat-Thu 10am-8pm"; structured hours are a follow-up
  humanTransferNumber: text("human_transfer_number"), // E.164 phone number or channel identifier calls/chats escalate to
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_agents_workspace_idx").on(table.workspaceId),
}));

/**
 * BYO AI provider keys. `encryptedKey`/`keyIv`/`keyTag` hold AES-256-GCM
 * ciphertext produced by lib/security/encryption.ts — plaintext is never
 * written to this table. Only server-side code (never a client bundle,
 * never a Server Component that could leak via RSC payload) may select
 * these three columns.
 */
export const aiProviderKeys = pgTable("ai_provider_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // openai | anthropic | google | deepseek
  label: text("label").notNull().default("Default key"),
  encryptedKey: text("encrypted_key").notNull(),
  keyIv: text("key_iv").notNull(),
  keyTag: text("key_tag").notNull(),
  lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_provider_keys_workspace_idx").on(table.workspaceId),
}));

/**
 * Knowledge base. `embedding` is added once pgvector is enabled on the
 * Neon project (`create extension vector;`) — left nullable/unset here
 * since no live Neon project exists in this build to run that migration
 * against. See lib/knowledge/embed.ts (not yet implemented) for the RAG
 * pipeline that will populate it. Until then, retrieval falls back to
 * loading all active items for the workspace (fine at small scale, not
 * at large knowledge-base scale — flagged in PDF report).
 */
export const knowledgeItems = pgTable("knowledge_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  sourceType: text("source_type").notNull().default("text"), // text | faq | pdf | document | url
  content: text("content").notNull(),
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  processedStatus: text("processed_status").notNull().default("pending"), // pending | processed | failed
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("knowledge_items_workspace_idx").on(table.workspaceId),
  activeIdx: index("knowledge_items_active_idx").on(table.workspaceId, table.isActive),
}));

export const aiBusinessRules = pgTable("ai_business_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ruleText: text("rule_text").notNull(),
  ruleType: text("rule_type").notNull().default("guardrail"), // guardrail | approval_threshold | disclosure_restriction
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_business_rules_workspace_idx").on(table.workspaceId),
}));

/**
 * Knowledge chunks for Semantic RAG (Retrieval-Augmented Generation).
 * Stores chunked text excerpts and their vector embeddings.
 * Supports pgvector cosine similarity ranking (<=> operator) and
 * hybrid search over large-scale knowledge bases.
 */
export const knowledgeChunks = pgTable("knowledge_chunks", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  knowledgeItemId: uuid("knowledge_item_id").notNull().references(() => knowledgeItems.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull().default(0),
  content: text("content").notNull(),
  embedding: text("embedding"), // Serialized vector or float array JSON string (supports pgvector vector(1536) / float[])
  metadata: text("metadata"), // Optional metadata string or json
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("knowledge_chunks_workspace_idx").on(table.workspaceId),
  itemIdx: index("knowledge_chunks_item_idx").on(table.knowledgeItemId),
}));

export const aiAgentsRelations = relations(aiAgents, ({ one }) => ({
  workspace: one(workspaces, { fields: [aiAgents.workspaceId], references: [workspaces.id] }),
}));

export const knowledgeChunksRelations = relations(knowledgeChunks, ({ one }) => ({
  knowledgeItem: one(knowledgeItems, { fields: [knowledgeChunks.knowledgeItemId], references: [knowledgeItems.id] }),
  workspace: one(workspaces, { fields: [knowledgeChunks.workspaceId], references: [workspaces.id] }),
}));
