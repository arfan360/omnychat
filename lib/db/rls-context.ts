import { db } from "@/db";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { schema } from "@/db";

export type DbTxClient = PostgresJsDatabase<typeof schema>;

/**
 * Runs `callback` inside a Postgres transaction with
 * `app.current_workspace_id` set for that transaction only, which is
 * what every RLS policy in Supabase / Postgres checks.
 *
 * Uses transaction-scoped `set_config(..., true)` (equivalent to SET LOCAL)
 * so pooled connections (including Supabase Transaction Pooler / PgBouncer)
 * NEVER leak tenant context across requests.
 */
export async function withTenantContext<T>(
  workspaceId: string,
  callback: (tx: DbTxClient) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.current_workspace_id', ${workspaceId}, true)`);
    return callback(tx as unknown as DbTxClient);
  });
}

/**
 * Service/webhook variant: sets tenant context after verifying a webhook
 * signature or external channel lookup rather than a user session.
 */
export const withVerifiedTenantContext = withTenantContext;

/**
 * Runs trusted platform-admin work inside a transaction allowed to inspect
 * every tenant. Callers MUST authenticate with requireSuperAdmin() first.
 */
export async function withSystemContext<T>(
  callback: (tx: DbTxClient) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.is_system_admin', 'true', true)`);
    return callback(tx as unknown as DbTxClient);
  });
}
