import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";

export const broadcastCampaigns = pgTable("broadcast_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  channel: text("channel").notNull().default("sms"), // sms | email | whatsapp
  message: text("message").notNull(),
  recipients: text("recipients").notNull(), // JSON string array of recipients or comma-separated
  status: text("status").notNull().default("completed"), // draft | sending | completed | failed
  totalCount: integer("total_count").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  logs: text("logs"), // JSON string details of dispatch log
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("broadcast_campaigns_workspace_idx").on(table.workspaceId),
}));
