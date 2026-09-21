import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import * as coreSchema from "./schema.core";
import * as authSchema from "./schema.auth";
import * as aiSchema from "./schema.ai";
import * as channelsSchema from "./schema.channels";
import * as connectedAppsSchema from "./schema.connected-apps";
import * as mediaSchema from "./schema.media";
import * as voiceSchema from "./schema.voice";
import * as broadcastSchema from "./schema.broadcast";

/**
 * Neon serverless HTTP driver — fits Vercel's serverless/edge functions
 * (no persistent TCP pool to manage). A queue worker doing high-frequency
 * background jobs should use `drizzle-orm/neon-serverless` with a pooled
 * `Pool` instead of per-query HTTP.
 *
 * DATABASE_URL must point at a real Neon project — none exists in this
 * build environment, so this client has not been exercised against a
 * live database. Schema correctness was checked via `drizzle-kit generate`
 * (see db/migrations) and TypeScript, not a live migration run.
 */
const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://placeholder:placeholder@localhost:5432/placeholder";
const sql = neon(connectionString);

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

export const db = drizzle(sql, { schema });
