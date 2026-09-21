import { pgTable, uuid, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { workspaces } from "./schema.core";

/**
 * Metadata-only table — actual image/video bytes live in Cloudinary.
 * Populated by lib/media/cloudinary.ts (upload signing + webhook),
 * which is not yet implemented in this build (no live Cloudinary
 * account to test signed uploads against — see PDF report).
 */
export const mediaAssets = pgTable("media_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  cloudinaryPublicId: text("cloudinary_public_id").notNull(),
  secureUrl: text("secure_url").notNull(),
  resourceType: text("resource_type").notNull(), // image | video | raw
  mimeType: text("mime_type"),
  width: integer("width"),
  height: integer("height"),
  purpose: text("purpose").notNull().default("general"), // product_image | business_logo | chat_attachment | ai_generated | marketing
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("media_assets_workspace_idx").on(table.workspaceId),
}));
