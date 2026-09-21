-- =====================================================================
-- 0004_connected_apps_tools.sql
-- Connected external applications (E-commerce, Rahmania Institute, etc.),
-- their granted permission scopes, the universal connector config,
-- and the approval queue for sensitive AI actions.
-- =====================================================================

create table if not exists connected_apps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  app_type text not null,          -- 'ecommerce' | 'rahmania_institute' | 'education' | 'quran' | 'universal'
  display_name text not null,
  base_url text,                   -- for universal connector
  auth_type text not null default 'api_key', -- api_key | oauth2 | signed_webhook
  encrypted_credentials text,      -- encrypted API key/token/secret
  credentials_iv text,
  credentials_tag text,
  status text not null default 'disconnected', -- disconnected | connected | error
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_connected_apps_workspace on connected_apps(workspace_id);

-- Granted permission scopes per connected app, e.g. 'products.read',
-- 'orders.create'. The AI tool layer checks this table on every call —
-- see lib/ai/tools/registry.ts -> checkPermission().
create table if not exists connected_app_permissions (
  id uuid primary key default gen_random_uuid(),
  connected_app_id uuid not null references connected_apps(id) on delete cascade,
  scope text not null,     -- e.g. products.read, inventory.read, orders.create, salary.read
  granted boolean not null default false,
  requires_approval boolean not null default false, -- e.g. refunds, destructive writes
  created_at timestamptz not null default now(),
  unique (connected_app_id, scope)
);

create index if not exists idx_connected_app_permissions_app on connected_app_permissions(connected_app_id);

-- Universal REST connector tool definitions: lets an admin describe a
-- new tool (endpoint + method + mapping) without shipping new code.
create table if not exists universal_connector_tools (
  id uuid primary key default gen_random_uuid(),
  connected_app_id uuid not null references connected_apps(id) on delete cascade,
  tool_name text not null,          -- e.g. 'get_product'
  http_method text not null default 'GET',
  endpoint_path text not null,      -- e.g. '/api/products/{id}'
  required_scope text not null,     -- must match a granted connected_app_permissions.scope
  request_template jsonb not null default '{}'::jsonb,  -- header/body/param templates
  response_mapping jsonb not null default '{}'::jsonb,   -- how to map the raw response into fields the AI can use
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (connected_app_id, tool_name)
);

create index if not exists idx_universal_tools_app on universal_connector_tools(connected_app_id);

-- Every tool call the AI makes (or attempts) is recorded here, regardless
-- of outcome, for audit purposes. This is distinct from ai_activity_log
-- (which is the customer-safe summary) — this table is the full audit trail.
create table if not exists tool_call_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete set null,
  connected_app_id uuid references connected_apps(id) on delete set null,
  tool_name text not null,
  requested_scope text not null,
  permission_check_passed boolean not null,
  tenant_check_passed boolean not null,
  http_status int,
  succeeded boolean not null default false,
  error_message text,
  request_summary jsonb not null default '{}'::jsonb, -- redacted, no secrets
  created_at timestamptz not null default now()
);

create index if not exists idx_tool_call_audit_workspace on tool_call_audit(workspace_id, created_at desc);

-- Sensitive actions (e.g. large refunds) queued for human approval before
-- the tool layer will actually execute them.
create type approval_status as enum ('pending', 'approved', 'rejected', 'expired');

create table if not exists pending_ai_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete cascade,
  connected_app_id uuid references connected_apps(id) on delete set null,
  tool_name text not null,
  requested_scope text not null,
  action_summary text not null,     -- human-readable, e.g. "Refund ৳50,000 for order #10293"
  payload jsonb not null default '{}'::jsonb,
  status approval_status not null default 'pending',
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists idx_pending_actions_workspace on pending_ai_actions(workspace_id, status);

alter table connected_apps enable row level security;
alter table connected_app_permissions enable row level security;
alter table universal_connector_tools enable row level security;
alter table tool_call_audit enable row level security;
alter table pending_ai_actions enable row level security;

create policy "members can read connected apps"
  on connected_apps for select using (is_workspace_member(workspace_id));
create policy "admins/owners can manage connected apps"
  on connected_apps for all
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

-- Permission/tool-definition tables are scoped via their parent connected_app's workspace.
create policy "members can read connected app permissions"
  on connected_app_permissions for select
  using (exists (
    select 1 from connected_apps ca
    where ca.id = connected_app_permissions.connected_app_id
      and is_workspace_member(ca.workspace_id)
  ));
create policy "admins/owners can manage connected app permissions"
  on connected_app_permissions for all
  using (exists (
    select 1 from connected_apps ca
    where ca.id = connected_app_permissions.connected_app_id
      and workspace_role_of(ca.workspace_id) in ('owner','admin')
  ))
  with check (exists (
    select 1 from connected_apps ca
    where ca.id = connected_app_permissions.connected_app_id
      and workspace_role_of(ca.workspace_id) in ('owner','admin')
  ));

create policy "members can read universal tools"
  on universal_connector_tools for select
  using (exists (
    select 1 from connected_apps ca
    where ca.id = universal_connector_tools.connected_app_id
      and is_workspace_member(ca.workspace_id)
  ));
create policy "admins/owners can manage universal tools"
  on universal_connector_tools for all
  using (exists (
    select 1 from connected_apps ca
    where ca.id = universal_connector_tools.connected_app_id
      and workspace_role_of(ca.workspace_id) in ('owner','admin')
  ))
  with check (exists (
    select 1 from connected_apps ca
    where ca.id = universal_connector_tools.connected_app_id
      and workspace_role_of(ca.workspace_id) in ('owner','admin')
  ));

create policy "members can read tool call audit"
  on tool_call_audit for select using (is_workspace_member(workspace_id));

create policy "members can read pending actions"
  on pending_ai_actions for select using (is_workspace_member(workspace_id));
create policy "admins/owners can decide pending actions"
  on pending_ai_actions for update
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

create trigger trg_connected_apps_updated_at
  before update on connected_apps
  for each row execute function set_updated_at();
