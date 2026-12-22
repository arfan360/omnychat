-- =====================================================================
-- 0001_row_level_security.sql
--
-- Closes the tenant-isolation gap flagged throughout AGENT.md: Drizzle
-- itself has no RLS equivalent, so this hand-written migration enables
-- native Postgres Row Level Security on every tenant-scoped table,
-- enforced by the database itself even if application code ever forgets
-- a `requireWorkspaceRole` check.
--
-- Strategy: the app's Postgres role sets a per-request session variable
-- (`app.current_workspace_id`) right after resolving the authenticated
-- user's workspace (see lib/db/rls-context.ts) — every policy below
-- checks rows against that session variable. Neon's serverless HTTP
-- driver executes each query as its own connection, so this session
-- variable is set via a leading `SET LOCAL` in the SAME transaction as
-- the query it protects (see lib/db/rls-context.ts's `withTenantContext`)
-- rather than relying on a session that outlives one request.
--
-- Run this AFTER 0000_*.sql (the Drizzle-generated schema migration).
-- This file is hand-written and lives outside db/schema.*.ts /
-- drizzle-kit generate on purpose — Drizzle's schema DSL has no RLS
-- policy primitive, so policies are managed here as plain SQL and must
-- be re-applied (or added to a new hand-written migration) if a new
-- tenant-scoped table is added later.
-- =====================================================================

-- Helper: current tenant, or NULL if not set for this transaction.
create or replace function app_current_workspace_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.current_workspace_id', true), '')::uuid;
$$;

-- Every tenant-scoped table gets the same shape of policy: rows are only
-- visible/writable when workspace_id matches the session's tenant
-- context. Tables reached only via a join to a tenant-scoped parent
-- (connected_app_permissions, universal_connector_tools) are scoped
-- through that parent's workspace_id instead, since they have no
-- workspace_id column of their own.

do $$
declare
  t text;
  tenant_scoped_tables text[] := array[
    'workspace_members', 'workspace_invites',
    'ai_agents', 'ai_provider_keys', 'knowledge_items', 'ai_business_rules',
    'channels', 'contacts', 'conversations', 'messages', 'ai_activity_log',
    'connected_apps', 'tool_call_audit', 'pending_ai_actions', 'media_assets',
    'ai_phone_numbers', 'ai_calls', 'ai_call_messages'
  ];
begin
  foreach t in array tenant_scoped_tables loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('alter table %I enable row level security', t);
      execute format('alter table %I force row level security', t); -- applies even to the table owner role
      execute format('drop policy if exists tenant_isolation on %I', t);
      execute format(
        'create policy tenant_isolation on %I using (workspace_id = app_current_workspace_id()) with check (workspace_id = app_current_workspace_id())',
        t
      );
    end if;
  end loop;
end $$;

-- `workspaces` itself has no `workspace_id` column (it IS the tenant) —
-- key its policy on its own `id`.
alter table workspaces enable row level security;
alter table workspaces force row level security;
drop policy if exists tenant_isolation on workspaces;
create policy tenant_isolation on workspaces
  using (id = app_current_workspace_id())
  with check (id = app_current_workspace_id());

-- `users` is intentionally NOT tenant-scoped (one user can belong to
-- multiple workspaces via workspace_members) — no RLS policy here by
-- design; access to a user row is controlled by application code
-- (a user can always read/update their own row via session.userId,
-- checked in lib/auth/session.ts + the relevant routes, not by tenant).

-- Child tables reached via a tenant-scoped parent, not directly:
alter table connected_app_permissions enable row level security;
alter table connected_app_permissions force row level security;
drop policy if exists tenant_isolation on connected_app_permissions;
create policy tenant_isolation on connected_app_permissions
  using (connected_app_id in (
    select id from connected_apps where workspace_id = app_current_workspace_id()
  ))
  with check (connected_app_id in (
    select id from connected_apps where workspace_id = app_current_workspace_id()
  ));

alter table universal_connector_tools enable row level security;
alter table universal_connector_tools force row level security;
drop policy if exists tenant_isolation on universal_connector_tools;
create policy tenant_isolation on universal_connector_tools
  using (connected_app_id in (
    select id from connected_apps where workspace_id = app_current_workspace_id()
  ))
  with check (connected_app_id in (
    select id from connected_apps where workspace_id = app_current_workspace_id()
  ));

-- IMPORTANT: RLS is defense-in-depth, not a replacement for
-- requireWorkspaceRole() — a request that fails to call
-- withTenantContext() before querying gets app_current_workspace_id() =
-- NULL, and every policy above evaluates to NULL = NULL which Postgres
-- treats as false, so the query correctly returns zero rows rather than
-- leaking data. Combined with the application-level checks, this closes
-- the gap where a forgotten tenant check previously meant a real leak.
