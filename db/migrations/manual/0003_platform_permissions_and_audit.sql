-- =====================================================================
-- 0003_platform_permissions_and_audit.sql
--
-- Adds dynamic per-workspace platform permissions, merchant-to-super-admin
-- permission requests, and an append-only super admin audit log.
-- Additive only — does not alter or delete any existing tables/data.
-- =====================================================================

create table if not exists workspace_platform_permissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  platform_key text not null,
  enabled boolean not null default false,
  granted_by_email text,
  note text,
  updated_at timestamptz not null default now()
);

create unique index if not exists workspace_platform_permissions_unique_idx
  on workspace_platform_permissions (workspace_id, platform_key);
create index if not exists workspace_platform_permissions_workspace_idx
  on workspace_platform_permissions (workspace_id);

create table if not exists platform_permission_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  requested_by_user_id uuid references users(id) on delete set null,
  requested_by_email text not null,
  platform_key text not null,
  business_details text,
  status text not null default 'pending',
  admin_note text,
  decided_by_email text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_perm_req_workspace_idx
  on platform_permission_requests (workspace_id);
create index if not exists platform_perm_req_status_idx
  on platform_permission_requests (status);

create table if not exists super_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null,
  action text not null,
  target_workspace_id uuid,
  target_workspace_name text,
  summary text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists super_admin_audit_created_idx
  on super_admin_audit_logs (created_at);
create index if not exists super_admin_audit_workspace_idx
  on super_admin_audit_logs (target_workspace_id);

-- Ensure helper functions exist even if 0001/0002 have not run yet
create or replace function app_current_workspace_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.current_workspace_id', true), '')::uuid;
$$;

create or replace function app_is_system_admin()
returns boolean
language sql
stable
as $$
  select current_setting('app.is_system_admin', true) = 'true';
$$;

-- RLS Policies (matching 0002_system_admin_rls.sql pattern)
alter table workspace_platform_permissions enable row level security;
alter table workspace_platform_permissions force row level security;
drop policy if exists tenant_isolation on workspace_platform_permissions;
create policy tenant_isolation on workspace_platform_permissions
  using (app_is_system_admin() or workspace_id = app_current_workspace_id())
  with check (app_is_system_admin() or workspace_id = app_current_workspace_id());

alter table platform_permission_requests enable row level security;
alter table platform_permission_requests force row level security;
drop policy if exists tenant_isolation on platform_permission_requests;
create policy tenant_isolation on platform_permission_requests
  using (app_is_system_admin() or workspace_id = app_current_workspace_id())
  with check (app_is_system_admin() or workspace_id = app_current_workspace_id());

alter table super_admin_audit_logs enable row level security;
alter table super_admin_audit_logs force row level security;
drop policy if exists system_admin_only on super_admin_audit_logs;
create policy system_admin_only on super_admin_audit_logs
  using (app_is_system_admin())
  with check (app_is_system_admin());

-- Backfill: grant already-connected channel platforms on existing active workspaces
-- so existing live stores keep working without disruption.
insert into workspace_platform_permissions (workspace_id, platform_key, enabled, granted_by_email, note)
select distinct c.workspace_id, c.channel_type, true, 'system-migration', 'Auto-granted for existing connected channel'
from channels c
on conflict (workspace_id, platform_key) do nothing;

-- Backfill: grant website_chat for existing active workspaces
insert into workspace_platform_permissions (workspace_id, platform_key, enabled, granted_by_email, note)
select w.id, 'website_chat', true, 'system-migration', 'Default enabled for existing active store'
from workspaces w
where w.status = 'active'
on conflict (workspace_id, platform_key) do nothing;
