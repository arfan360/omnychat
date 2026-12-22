import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  bigint,
  jsonb,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";
import { aiAgents } from "./schema.ai";
import { contacts } from "./schema.channels";

/**
 * AI Voice Agent module. Reuses `workspaces` (tenant), `ai_agents`
 * (agent config — extended with voice fields in schema.ai.ts) and
 * `contacts` (caller identity, same table messaging channels use) rather
 * than duplicating any of them. Only genuinely new entities — phone
 * numbers and call records — are introduced here.
 */

export const telephonyProviderEnum = pgEnum("telephony_provider", ["twilio", "sip", "none"]);

/**
 * A connected phone number for a workspace. `status` starts at
 * 'requires_configuration' rather than a fabricated 'connected' —
 * per the "no fake features" rule, a number is only 'connected' once a
 * real provider call (e.g. Twilio's number-lookup/verify API) has
 * actually succeeded, which requires live credentials this build does
 * not have.
 */
export const aiPhoneNumbers = pgTable("ai_phone_numbers", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
  phoneNumber: text("phone_number").notNull(), // E.164, e.g. +8801XXXXXXXXX
  provider: telephonyProviderEnum("provider").notNull().default("none"),
  encryptedCredentials: text("encrypted_credentials"), // provider account SID/auth token or SIP credentials, AES-256-GCM
  credentialsIv: text("credentials_iv"),
  credentialsTag: text("credentials_tag"),
  status: text("status").notNull().default("requires_configuration"), // requires_configuration | connecting | connected | error | disconnected
  lastError: text("last_error"),
  inboundEnabled: boolean("inbound_enabled").notNull().default(false),
  outboundEnabled: boolean("outbound_enabled").notNull().default(false),
  recordingEnabled: boolean("recording_enabled").notNull().default(false),
  transcriptEnabled: boolean("transcript_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_phone_numbers_workspace_idx").on(table.workspaceId),
  uniqueNumber: uniqueIndex("ai_phone_numbers_unique_idx").on(table.workspaceId, table.phoneNumber),
}));

export const callingModeEnum = pgEnum("calling_mode", ["computer", "android", "both"]);
export const deviceTypeEnum = pgEnum("device_type", ["computer", "android"]);
export const deviceStatusEnum = pgEnum("device_status", ["online", "offline", "busy"]);
export const scheduleStatusEnum = pgEnum("schedule_status", [
  "scheduled", "queued", "assigned", "initiating", "ringing",
  "connected", "ai_active", "completed", "no_answer", "busy", "failed", "cancelled",
]);

/**
 * Registered calling devices (Computers and Android phones).
 * Each device holds a secure device_token for independent backend communication
 * without relying on a browser session (critical for Computer-OFF Android mode).
 */
export const aiCallingDevices = pgTable("ai_calling_devices", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  deviceType: deviceTypeEnum("device_type").notNull().default("android"),
  deviceName: text("device_name").notNull(),
  deviceToken: text("device_token").notNull(), // 64-char crypto token
  status: deviceStatusEnum("status").notNull().default("offline"),
  batteryLevel: integer("battery_level"), // 0-100
  networkType: text("network_type"), // wifi | cellular_4g | cellular_5g | ethernet
  simInfo: text("sim_info"), // SIM carrier name (e.g. Grameenphone, Robi, Banglalink)
  lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
  capabilities: jsonb("capabilities").notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_calling_devices_workspace_idx").on(table.workspaceId),
  tokenIdx: uniqueIndex("ai_calling_devices_token_idx").on(table.deviceToken),
}));

/**
 * Workspace AI Calling settings, including the master Automatic Calling toggle.
 */
export const aiCallingSettings = pgTable("ai_calling_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  autoCallingEnabled: boolean("auto_calling_enabled").notNull().default(true),
  defaultCallingMode: callingModeEnum("default_calling_mode").notNull().default("computer"),
  defaultDeviceId: uuid("default_device_id").references(() => aiCallingDevices.id, { onDelete: "set null" }),
  fallbackPolicy: text("fallback_policy").notNull().default("none"), // none | fallback_to_android | fallback_to_computer | smart_balance
  concurrencyLimit: integer("concurrency_limit").notNull().default(2),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: uniqueIndex("ai_calling_settings_workspace_idx").on(table.workspaceId),
}));

/**
 * Unified scheduled AI call jobs. Supports Computer, Android, and Computer+Android modes.
 * Contains unique execution_lock to prevent duplicate execution across devices.
 */
export const aiCallSchedules = pgTable("ai_call_schedules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
  phoneNumber: text("phone_number").notNull(),
  customerName: text("customer_name"),
  callingMode: callingModeEnum("calling_mode").notNull().default("computer"),
  assignedDeviceId: uuid("assigned_device_id").references(() => aiCallingDevices.id, { onDelete: "set null" }),
  fallbackPolicy: text("fallback_policy").notNull().default("none"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  repeatInterval: text("repeat_interval").notNull().default("none"), // none | daily | weekly | monthly
  customInstructions: text("custom_instructions"),
  callSettings: jsonb("call_settings").notNull().default({}), // { maxDurationSeconds: 300, bargeIn: true, languageMode: "auto" }
  status: scheduleStatusEnum("status").notNull().default("scheduled"),
  executionLock: text("execution_lock"), // unique reservation token
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  executedAt: timestamp("executed_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  resultCallId: uuid("result_call_id"), // call ID produced when executed
  errorMessage: text("error_message"),
  retryCount: integer("retry_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_call_schedules_workspace_idx").on(table.workspaceId, table.scheduledAt),
  statusIdx: index("ai_call_schedules_status_idx").on(table.workspaceId, table.status),
}));

export const callDirectionEnum = pgEnum("call_direction", ["inbound", "outbound"]);
export const callStatusEnum = pgEnum("call_status", [
  "connecting", "active", "transferring", "completed", "failed", "missed",
]);
export const callSourceEnum = pgEnum("call_source", ["browser", "phone", "sip", "android"]);

/**
 * One row per call, regardless of source (browser-mic MVP, real phone
 * number, SIP, or Android device). Extended with callingMode and device tracking.
 */
export const aiCalls = pgTable("ai_calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
  phoneNumberId: uuid("phone_number_id").references(() => aiPhoneNumbers.id, { onDelete: "set null" }), // null for browser calls
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  source: callSourceEnum("source").notNull().default("browser"),
  callingMode: callingModeEnum("calling_mode").notNull().default("computer"),
  deviceId: uuid("device_id").references(() => aiCallingDevices.id, { onDelete: "set null" }),
  deviceName: text("device_name"),
  scheduleId: uuid("schedule_id").references(() => aiCallSchedules.id, { onDelete: "set null" }),
  direction: callDirectionEnum("direction").notNull().default("inbound"),
  status: callStatusEnum("status").notNull().default("connecting"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds"),
  transferredTo: text("transferred_to"), // human transfer destination, if any
  recordingUrl: text("recording_url"), // Cloudinary secure_url, once recording is wired
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_calls_workspace_idx").on(table.workspaceId, table.createdAt),
}));

export const callSpeakerEnum = pgEnum("call_speaker", ["customer", "ai", "human", "system"]);

/** Turn-by-turn transcript, mirroring `messages` for text channels but scoped to a call. */
export const aiCallMessages = pgTable("ai_call_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  callId: uuid("call_id").notNull().references(() => aiCalls.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  speaker: callSpeakerEnum("speaker").notNull(),
  transcriptText: text("transcript_text").notNull(),
  toolCalls: jsonb("tool_calls").notNull().default([]), // [{name, arguments, result_summary}] — no chain-of-thought, customer-safe only
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  callIdx: index("ai_call_messages_call_idx").on(table.callId, table.createdAt),
  workspaceIdx: index("ai_call_messages_workspace_idx").on(table.workspaceId),
}));

/**
 * AI Voice Contacts directory for AI Voice Dispatcher ("রাকিব ভাইকে কল দাও").
 * Maps colloquial names/aliases ("রাকিব ভাই", "মামা", "Rakib vai") to phone numbers (+8801XXXXXXXXX).
 */
export const aiVoiceContacts = pgTable("ai_voice_contacts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(), // display name, e.g. "রাকিব ভাই"
  phoneNumber: text("phone_number").notNull(), // E.164 or local phone number e.g. "+8801712345678" or "01712345678"
  aliases: text("aliases").array().notNull().default([]), // ["রাকিব", "rakib", "rakib vai"]
  relationship: text("relationship"), // e.g. "brother", "friend", "colleague", "client"
  notes: text("notes"),
  preferredCallingMode: callingModeEnum("preferred_calling_mode").notNull().default("android"),
  preferredDeviceId: uuid("preferred_device_id").references(() => aiCallingDevices.id, { onDelete: "set null" }),
  callCount: integer("call_count").notNull().default(0),
  lastCalledAt: timestamp("last_called_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("ai_voice_contacts_workspace_idx").on(table.workspaceId),
  nameIdx: index("ai_voice_contacts_name_idx").on(table.workspaceId, table.name),
}));

/**
 * Persistent WebRTC SDP / ICE signaling table.
 * Replaces volatile in-memory Map so WebRTC signaling survives HMR, restarts,
 * and multi-instance / serverless deployments. Signals expire after 10 minutes.
 */
export const webrtcSignals = pgTable("webrtc_signals", {
  id: uuid("id").defaultRandom().primaryKey(),
  callId: uuid("call_id").notNull().references(() => aiCalls.id, { onDelete: "cascade" }),
  sender: text("sender").notNull(), // "agent" | "customer"
  type: text("type").notNull(), // "offer" | "answer" | "candidate" | "leave"
  data: jsonb("data"),
  timestampMs: bigint("timestamp_ms", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  callTsIdx: index("webrtc_signals_call_ts_idx").on(table.callId, table.timestampMs),
  createdIdx: index("webrtc_signals_created_idx").on(table.createdAt),
}));


