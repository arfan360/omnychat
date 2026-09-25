import { drizzle } from "drizzle-orm/neon-serverless";
import { Pool } from "@neondatabase/serverless";
import * as coreSchema from "./schema.core";
import * as authSchema from "./schema.auth";
import * as aiSchema from "./schema.ai";
import * as channelsSchema from "./schema.channels";
import * as connectedAppsSchema from "./schema.connected-apps";
import * as mediaSchema from "./schema.media";
import * as voiceSchema from "./schema.voice";
import * as broadcastSchema from "./schema.broadcast";

/**
 * Neon serverless Pool driver — required because tenant RLS uses
 * transaction-scoped `SET LOCAL`/`set_config` values. The HTTP driver does
 * not support transactions, so it cannot safely activate the RLS context.
 *
 * DATABASE_URL must point at a real Neon project — none exists in this
 * build environment, so this client has not been exercised against a
 * live database. Schema correctness was checked via `drizzle-kit generate`
 * (see db/migrations) and TypeScript, not a live migration run.
 */
const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://placeholder:placeholder@localhost:5432/placeholder";
const pool = new Pool({ connectionString });

export const schema = {
  ...coreSchema,
  ...authSchema,
  ...aiSchema,
  ...channelsSchema,
  ...connectedAppsSchema,
  ...mediaSchema,
  ...voiceSchema,
  ...broadcastSchema,
};

export const db = drizzle(pool, { schema });
