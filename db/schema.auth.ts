import { pgTable, uuid, text, timestamp, boolean } from "drizzle-orm/pg-core";

/**
 * Neon/Drizzle has no built-in auth service (unlike Supabase Auth).
 * This is a deliberately minimal users table to unblock schema
 * modeling; a real implementation needs to choose and wire up one of:
 *   - Auth.js (NextAuth) with the Drizzle adapter
 *   - Clerk / WorkOS (hosted auth, still store a mirrored `users` row)
 *   - A hand-rolled email+password flow (bcrypt/argon2 + session cookies)
 *
 * None of these are implemented yet — see PDF report "Known
 * limitations". Password hash storage, email verification, and session
 * management are all still open work.
 */
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"), // null if using an external/hosted auth provider instead
  emailVerified: boolean("email_verified").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
