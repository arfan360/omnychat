import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";
import { users } from "./schema.auth";

export const agentTasks = pgTable(
  "agent_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    command: text("command").notNull(),
    taskType: text("task_type").notNull().default("general"),
    targetDevice: text("target_device").notNull().default("desktop"),
    status: text("status").notNull().default("queued"),
    requiresApproval: boolean("requires_approval").notNull().default(false),
    audioMode: text("audio_mode").notNull().default("local"),
    approvalChannel: text("approval_channel"),
    resultSummary: text("result_summary"),
    screenshotDataUrl: text("screenshot_data_url"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    wsCreatedIdx: index("agent_tasks_workspace_created_idx").on(table.workspaceId, table.createdAt),
    wsStatusIdx: index("agent_tasks_workspace_status_idx").on(table.workspaceId, table.status),
  })
);

export const desktopDevices = pgTable(
  "desktop_devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    deviceName: text("device_name").notNull().default("Windows PC"),
    osPlatform: text("os_platform").notNull().default("win32"),
    audioMode: text("audio_mode").notNull().default("local"),
    micMuted: boolean("mic_muted").notNull().default(false),
    killSwitchActive: boolean("kill_switch_active").notNull().default(false),
    status: text("status").notNull().default("online"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    wsDeviceUnique: uniqueIndex("desktop_devices_workspace_name_idx").on(
      table.workspaceId,
      table.deviceName
    ),
  })
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    deviceLabel: text("device_label"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    wsIdx: index("push_subscriptions_workspace_idx").on(table.workspaceId),
  })
);

export const taskApprovalAttempts = pgTable(
  "task_approval_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => agentTasks.id, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    channel: text("channel").notNull(),
    status: text("status").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    taskIdx: index("task_approval_attempts_task_idx").on(table.taskId, table.stepOrder),
    wsIdx: index("task_approval_attempts_workspace_idx").on(table.workspaceId, table.createdAt),
  })
);

export const devicePairingSessions = pgTable(
  "device_pairing_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pairCode: text("pair_code").notNull(),
    pollSecretHash: text("poll_secret_hash").notNull().unique(),
    deviceType: text("device_type").notNull(),
    deviceName: text("device_name").notNull(),
    osPlatform: text("os_platform"),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
    issuedTokenEnc: text("issued_token_enc"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    codeIdx: index("device_pairing_code_idx").on(table.pairCode, table.status),
    expiresIdx: index("device_pairing_expires_idx").on(table.expiresAt),
  })
);
