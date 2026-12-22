-- =====================================================================
-- 0002_system_admin_rls.sql
--
-- Allows explicitly authenticated platform-admin transactions to inspect
-- aggregate tenant data while keeping all ordinary requests fail-closed.
-- The application sets app.is_system_admin only inside withSystemContext()
-- after requireSuperAdmin() succeeds. Never set this variable from a
-- client-controlled value.
-- =====================================================================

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

do $$
declare
  t text;
  tenant_scoped_tables text[] := array[
    'workspace_members', 'workspace_invites', 'ai_agents',
    'ai_provider_keys', 'knowledge_items', 'ai_business_rules',
    'channels', 'contacts', 'conversations', 'messages',
    'ai_activity_log', 'connected_apps', 'tool_call_audit',
    'pending_ai_actions', 'media_assets', 'ai_phone_numbers',
    'ai_calls', 'ai_call_messages'
  ];
begin
  foreach t in array tenant_scoped_tables loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('alter table %I enable row level security', t);
      execute format('alter table %I force row level security', t);
      execute format('drop policy if exists tenant_isolation on %I', t);
      execute format(
        'create policy tenant_isolation on %I using (app_is_system_admin() or workspace_id = app_current_workspace_id()) with check (app_is_system_admin() or workspace_id = app_current_workspace_id())',
        t
      );
    end if;
  end loop;
end $$;

alter table workspaces enable row level security;
alter table workspaces force row level security;
drop policy if exists tenant_isolation on workspaces;
create policy tenant_isolation on workspaces
  using (app_is_system_admin() or id = app_current_workspace_id())
  with check (app_is_system_admin() or id = app_current_workspace_id());

alter table connected_app_permissions enable row level security;
alter table connected_app_permissions force row level security;
drop policy if exists tenant_isolation on connected_app_permissions;
create policy tenant_isolation on connected_app_permissions
  using (
    app_is_system_admin()
    or connected_app_id in (
      select id from connected_apps where workspace_id = app_current_workspace_id()
    )
  )
  with check (
    app_is_system_admin()
    or connected_app_id in (
      select id from connected_apps where workspace_id = app_current_workspace_id()
    )
  );

alter table universal_connector_tools enable row level security;
alter table universal_connector_tools force row level security;
drop policy if exists tenant_isolation on universal_connector_tools;
create policy tenant_isolation on universal_connector_tools
  using (
    app_is_system_admin()
    or connected_app_id in (
      select id from connected_apps where workspace_id = app_current_workspace_id()
    )
  )
  with check (
    app_is_system_admin()
    or connected_app_id in (
      select id from connected_apps where workspace_id = app_current_workspace_id()
    )
  );
