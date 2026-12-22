import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  numeric,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./schema.core";
import { conversations, contacts } from "./schema.channels";
import { users } from "./schema.auth";

/**
 * ═════════════════════════════════════════════════════════════════════════════
 * E-COMMERCE, ORDER MANAGEMENT SYSTEM (OMS), CATALOG, COUPONS & LEADS
 * ═════════════════════════════════════════════════════════════════════════════
 * Provides native social commerce, in-chat order booking, automated courier
 * fulfillment (Steadfast/Pathao), customer fraud risk score, and lead tracking.
 */

// ─── 1. Product Catalog ──────────────────────────────────────────────────────
export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  price: numeric("price", { precision: 12, scale: 2 }).notNull(),
  regularPrice: numeric("regular_price", { precision: 12, scale: 2 }),
  stockQuantity: integer("stock_quantity").notNull().default(100),
  images: text("images").array().notNull().default([]),
  sizes: text("sizes").array().notNull().default([]), // e.g. ["S", "M", "L", "XL", "XXL"]
  colors: text("colors").array().notNull().default([]), // e.g. ["Black", "White", "Navy"]
  category: text("category").default("General"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("products_workspace_idx").on(table.workspaceId),
  slugIdx: uniqueIndex("products_workspace_slug_idx").on(table.workspaceId, table.slug),
  activeIdx: index("products_workspace_active_idx").on(table.workspaceId, table.isActive),
}));

// ─── 2. Coupons & Discounts ──────────────────────────────────────────────────
export const coupons = pgTable("coupons", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  discountType: text("discount_type").notNull().default("percentage"), // percentage | fixed | free_delivery
  discountValue: numeric("discount_value", { precision: 10, scale: 2 }).notNull(),
  minOrderAmount: numeric("min_order_amount", { precision: 10, scale: 2 }).default("0"),
  maxDiscountAmount: numeric("max_discount_amount", { precision: 10, scale: 2 }),
  expiryDate: timestamp("expiry_date", { withTimezone: true }),
  usageLimit: integer("usage_limit"),
  usageCount: integer("usage_count").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("coupons_workspace_idx").on(table.workspaceId),
  codeIdx: uniqueIndex("coupons_workspace_code_idx").on(table.workspaceId, table.code),
}));

// ─── 3. Orders (OMS Pipeline) ────────────────────────────────────────────────
export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  orderNumber: text("order_number").notNull(), // e.g. "ORD-10024"
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  channelType: text("channel_type").notNull().default("facebook"), // facebook | whatsapp | instagram | website | manual

  // Customer Delivery Info
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  deliveryCity: text("delivery_city").notNull().default("Dhaka"),

  // Status Lifecycle: pending -> on_hold -> approved -> processing -> in_transit -> delivered | cancelled | returned
  status: text("status").notNull().default("pending"),

  // Financials
  subtotal: numeric("subtotal", { precision: 12, scale: 2 }).notNull(),
  discount: numeric("discount", { precision: 12, scale: 2 }).notNull().default("0"),
  couponCode: text("coupon_code"),
  deliveryFee: numeric("delivery_fee", { precision: 10, scale: 2 }).notNull().default("70"),
  totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull(),
  paidAmount: numeric("paid_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  dueAmount: numeric("due_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  paymentStatus: text("payment_status").notNull().default("unpaid"), // unpaid | paid | partial
  paymentMethod: text("payment_method").notNull().default("cod"), // cod | bkash | nagad

  // Courier Integration (Steadfast / Pathao / RedX)
  courierName: text("courier_name").default("steadfast"),
  courierConsignmentId: text("courier_consignment_id"),
  courierTrackingCode: text("courier_tracking_code"),
  courierStatus: text("courier_status"),
  estimatedDeliveryDate: text("estimated_delivery_date"),

  // Metadata
  customerNotes: text("customer_notes"),
  internalNotes: text("internal_notes"),
  cancelReason: text("cancel_reason"), // e.g. "দাম বেশি", "দেরি ডেলিভারি", "ভুয়া অর্ডার"

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("orders_workspace_idx").on(table.workspaceId),
  orderNumberIdx: uniqueIndex("orders_order_number_idx").on(table.workspaceId, table.orderNumber),
  phoneIdx: index("orders_phone_idx").on(table.workspaceId, table.customerPhone),
  statusIdx: index("orders_status_idx").on(table.workspaceId, table.status),
  createdIdx: index("orders_created_idx").on(table.workspaceId, table.createdAt),
}));

// ─── 4. Order Line Items ─────────────────────────────────────────────────────
export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  productName: text("product_name").notNull(),
  productImage: text("product_image"),
  quantity: integer("quantity").notNull().default(1),
  unitPrice: numeric("unit_price", { precision: 12, scale: 2 }).notNull(),
  totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull(),
  size: text("size"),
  color: text("color"),
}, (table) => ({
  orderIdx: index("order_items_order_idx").on(table.orderId),
}));

// ─── 5. Customer 360 Notes (টিমের অভ্যন্তরীণ নোট) ───────────────────────────
export const customerNotes = pgTable("customer_notes", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
  noteText: text("note_text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceContactIdx: index("customer_notes_contact_idx").on(table.workspaceId, table.contactId),
}));

// ─── 6. Leads & Smart Follow-Up Pipeline ─────────────────────────────────────
export const leads = pgTable("leads", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  phone: text("phone"),
  stage: text("stage").notNull().default("interested"), // interested | negotiating | follow_up | won | lost
  dealValue: numeric("deal_value", { precision: 12, scale: 2 }),
  followUpDate: timestamp("follow_up_date", { withTimezone: true }),
  lostReason: text("lost_reason"), // e.g. "দাম বেশি", "কালার নেই", "অন্য কোথা থেকে কিনেছে"
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  workspaceIdx: index("leads_workspace_idx").on(table.workspaceId),
  stageIdx: index("leads_stage_idx").on(table.workspaceId, table.stage),
  followUpIdx: index("leads_follow_up_idx").on(table.workspaceId, table.followUpDate),
}));

// ─── Relations ───────────────────────────────────────────────────────────────
export const productsRelations = relations(products, ({ one }) => ({
  workspace: one(workspaces, { fields: [products.workspaceId], references: [workspaces.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  workspace: one(workspaces, { fields: [orders.workspaceId], references: [workspaces.id] }),
  conversation: one(conversations, { fields: [orders.conversationId], references: [conversations.id] }),
  contact: one(contacts, { fields: [orders.contactId], references: [contacts.id] }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
}));
