import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as coreSchema from "./schema.core";
import * as authSchema from "./schema.auth";
import * as aiSchema from "./schema.ai";
import * as channelsSchema from "./schema.channels";
import * as connectedAppsSchema from "./schema.connected-apps";
import * as mediaSchema from "./schema.media";
import * as voiceSchema from "./schema.voice";
import * as broadcastSchema from "./schema.broadcast";
import * as smsSchema from "./schema.sms";
import * as ecommerceSchema from "./schema.ecommerce";
import * as growthSchema from "./schema.growth";

/**
 * Standard PostgreSQL driver (`postgres-js`) — fully compatible with:
 *   - Supabase Postgres (Transaction Pooler port 6543, Session Pooler / Direct 5432)
 *   - Standard self-hosted / managed PostgreSQL (and Neon)
 *
 * Uses `prepare: false` as recommended by Supabase for PgBouncer Transaction
 * Pooler compatibility, and supports transaction-scoped `set_config` for RLS.
 */
const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://placeholder:placeholder@localhost:5432/placeholder";

// Reuse client across HMR reloads in Next.js dev mode
const globalForDb = globalThis as unknown as {
  _pgClient?: ReturnType<typeof postgres>;
};

const client =
  globalForDb._pgClient ??
  postgres(connectionString, {
    prepare: false, // Required for Supabase Transaction Pooler (PgBouncer :6543)
    max: 15,
    idle_timeout: 15,
    max_lifetime: 60 * 5,
    connect_timeout: 10,
    ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
      ? false
      : "require",
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb._pgClient = client;
}

export const schema = {
  ...coreSchema,
  ...authSchema,
  ...aiSchema,
  ...channelsSchema,
  ...connectedAppsSchema,
  ...mediaSchema,
  ...voiceSchema,
  ...broadcastSchema,
  ...smsSchema,
  ...ecommerceSchema,
  ...growthSchema,
};

export const db = drizzle(client, { schema });
export type AppDatabase = typeof db;
