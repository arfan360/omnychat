-- =====================================================================
-- 0001_core_multitenant.sql
-- Foundation: workspaces (tenants), membership, roles.
-- Every other table in this system hangs off workspace_id and is
-- protected by Row Level Security (RLS) so tenant isolation is
-- enforced at the database layer, not just in application code.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Workspaces = tenants. One business = one workspace.
-- ---------------------------------------------------------------------
create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  business_type text not null default 'general', -- e.g. 'ecommerce', 'institute', 'education', 'quran', 'general'
  plan text not null default 'free',              -- free | starter | pro | business | enterprise
  status text not null default 'active',          -- active | suspended | cancelled
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Workspace membership: who belongs to which workspace, with what role.
-- Role drives what a human user can do in the dashboard.
-- (This is separate from AI tool permissions, defined in 0005.)
-- ---------------------------------------------------------------------
create type workspace_role as enum ('owner', 'admin', 'agent', 'viewer');

create table if not exists workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role workspace_role not null default 'agent',
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists idx_workspace_members_user on workspace_members(user_id);
create index if not exists idx_workspace_members_workspace on workspace_members(workspace_id);

-- ---------------------------------------------------------------------
-- Pending invitations to a workspace (email-based).
-- ---------------------------------------------------------------------
create table if not exists workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  email text not null,
  role workspace_role not null default 'agent',
  invited_by uuid references auth.users(id),
  token uuid not null default gen_random_uuid(),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

-- ---------------------------------------------------------------------
-- Helper: is the current authenticated user a member of a given workspace?
-- SECURITY DEFINER so it can be used inside RLS policies without
-- recursive-RLS problems, but it only ever reads workspace_members
-- scoped to auth.uid() — it cannot be used to leak other tenants' data.
-- ---------------------------------------------------------------------
create or replace function is_workspace_member(target_workspace_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = target_workspace_id
      and user_id = auth.uid()
  );
$$;

create or replace function workspace_role_of(target_workspace_id uuid)
returns workspace_role
language sql
security definer
set search_path = public
stable
as $$
  select role from workspace_members
  where workspace_id = target_workspace_id
    and user_id = auth.uid()
  limit 1;
$$;

alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table workspace_invites enable row level security;

create policy "workspace members can read their workspace"
  on workspaces for select
  using (is_workspace_member(id));

create policy "owners/admins can update their workspace"
  on workspaces for update
  using (workspace_role_of(id) in ('owner', 'admin'));

create policy "authenticated users can create a workspace"
  on workspaces for insert
  with check (auth.uid() is not null);

create policy "members can read their own membership rows"
  on workspace_members for select
  using (is_workspace_member(workspace_id));

create policy "owners/admins can manage membership"
  on workspace_members for all
  using (workspace_role_of(workspace_id) in ('owner', 'admin'))
  with check (workspace_role_of(workspace_id) in ('owner', 'admin'));

create policy "owners/admins can manage invites"
  on workspace_invites for all
  using (workspace_role_of(workspace_id) in ('owner', 'admin'))
  with check (workspace_role_of(workspace_id) in ('owner', 'admin'));

-- updated_at trigger helper, reused by later migrations
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_workspaces_updated_at
  before update on workspaces
  for each row execute function set_updated_at();
