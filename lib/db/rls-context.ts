import { db } from "@/db";
import { sql } from "drizzle-orm";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";

/**
 * Runs `callback` inside a Postgres transaction with
 * `app.current_workspace_id` set for that transaction only, which is
 * what every RLS policy in db/migrations/manual/0001_row_level_security.sql
 * checks. This is what makes RLS a REAL enforcement boundary rather than
 * a set of policies nothing ever activates.
 *
 * Uses `SET LOCAL` (transaction-scoped, not session-scoped) because
 * Neon's HTTP driver has no long-lived session between calls — only a
 * `db.transaction()` block guarantees the `SET LOCAL` and the queries
 * that follow it run against the same underlying connection.
 *
 * Every query that touches a tenant-scoped table MUST run through this
 * (or already be inside one) — a query issued via the bare `db` export
 * outside this wrapper has no workspace context set, so RLS policies
 * evaluate `workspace_id = NULL`, which Postgres treats as unknown/false
 * and returns zero rows. That fails closed (safe) rather than leaking
 * data, but it also means "forgot to wrap it" shows up as a confusing
 * empty-result bug rather than a security hole — wrap early, wrap always.
 */
export async function withTenantContext<T>(
  workspaceId: string,
  callback: (tx: NeonHttpDatabase) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    // Parameterized via sql.raw is intentionally avoided for the value —
    // `sql` template interpolation below is parameterized by drizzle,
    // not string-concatenated, so this is not SQL-injectable via
    // workspaceId even though workspaceId is caller-supplied.
    await tx.execute(sql`select set_config('app.current_workspace_id', ${workspaceId}, true)`);
    return callback(tx as unknown as NeonHttpDatabase);
  });
}

/**
 * Service/webhook variant: identical mechanism, named separately so call
 * sites document WHY they're setting tenant context without a
 * user-attached session (e.g. after resolving tenant from a verified
 * webhook payload rather than from `requireWorkspaceRole`).
 */
export const withVerifiedTenantContext = withTenantContext;

/**
 * Runs trusted platform-admin work in a transaction that is allowed to see
 * every tenant. Callers must authenticate with requireSuperAdmin() before
 * entering this context; it is never used for merchant requests.
 */
export async function withSystemContext<T>(
  callback: (tx: NeonHttpDatabase) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.is_system_admin', 'true', true)`);
    return callback(tx as unknown as NeonHttpDatabase);
  });
}
