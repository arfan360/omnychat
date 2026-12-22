const pgMod = require("postgres");
const postgres = pgMod.default || pgMod;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Point it to your Supabase Postgres connection string.");
  }

  const sql = postgres(url, {
    prepare: false,
    ssl: url.includes("localhost") || url.includes("127.0.0.1") ? false : "require",
  });

  try {
    console.log("Applying RLS helper functions...");
    await sql.unsafe(`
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
    `);

    console.log("Applying tenant_scoped_tables RLS policies...");
    await sql.unsafe(`
      do $$
      declare
        t text;
        tenant_scoped_tables text[] := array[
          'workspace_members', 'workspace_invites',
          'workspace_platform_permissions', 'platform_permission_requests',
          'ai_agents', 'ai_provider_keys', 'knowledge_items', 'knowledge_chunks', 'ai_business_rules',
          'channels', 'contacts', 'conversations', 'messages', 'ai_activity_log',
          'connected_apps', 'tool_call_audit', 'pending_ai_actions', 'media_assets',
          'ai_phone_numbers', 'ai_calls', 'ai_call_messages',
          'ai_calling_settings', 'ai_calling_devices', 'ai_call_schedules',
          'broadcast_campaigns'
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
    `);

    console.log("Applying workspaces policy...");
    await sql.unsafe(`
      alter table workspaces enable row level security;
      alter table workspaces force row level security;
      drop policy if exists tenant_isolation on workspaces;
      create policy tenant_isolation on workspaces
        using (app_is_system_admin() or id = app_current_workspace_id())
        with check (app_is_system_admin() or id = app_current_workspace_id());
    `);

    console.log("Applying connected_app_permissions & universal_connector_tools policies...");
    await sql.unsafe(`
      alter table connected_app_permissions enable row level security;
      alter table connected_app_permissions force row level security;
      drop policy if exists tenant_isolation on connected_app_permissions;
      create policy tenant_isolation on connected_app_permissions
        using (app_is_system_admin() or connected_app_id in (select id from connected_apps where workspace_id = app_current_workspace_id()))
        with check (app_is_system_admin() or connected_app_id in (select id from connected_apps where workspace_id = app_current_workspace_id()));

      alter table universal_connector_tools enable row level security;
      alter table universal_connector_tools force row level security;
      drop policy if exists tenant_isolation on universal_connector_tools;
      create policy tenant_isolation on universal_connector_tools
        using (app_is_system_admin() or connected_app_id in (select id from connected_apps where workspace_id = app_current_workspace_id()))
        with check (app_is_system_admin() or connected_app_id in (select id from connected_apps where workspace_id = app_current_workspace_id()));
    `);

    console.log("Applying super_admin_audit_logs policy...");
    await sql.unsafe(`
      do $$
      begin
        if to_regclass('public.super_admin_audit_logs') is not null then
          execute 'alter table super_admin_audit_logs enable row level security';
          execute 'alter table super_admin_audit_logs force row level security';
          execute 'drop policy if exists system_admin_only on super_admin_audit_logs';
          execute 'create policy system_admin_only on super_admin_audit_logs using (app_is_system_admin()) with check (app_is_system_admin())';
        end if;
      end $$;
    `);
  } finally {
    await sql.end();
  }

  console.log("SUCCESS: All RLS policies applied to Supabase / Postgres!");
}

main().catch((err) => {
  console.error("Error applying RLS:", err);
  process.exit(1);
});
