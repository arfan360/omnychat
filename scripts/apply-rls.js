const { neon } = require("@neondatabase/serverless");

async function main() {
  const sql = neon(process.env.DATABASE_URL);

  console.log("Applying RLS helper function...");
  await sql.query(`
    create or replace function app_current_workspace_id()
    returns uuid
    language sql
    stable
    as $$
      select nullif(current_setting('app.current_workspace_id', true), '')::uuid;
    $$;
  `);

  console.log("Applying tenant_scoped_tables RLS block...");
  await sql.query(`
    do $$
    declare
      t text;
      tenant_scoped_tables text[] := array[
        'workspace_members', 'workspace_invites',
        'ai_agents', 'ai_provider_keys', 'knowledge_items', 'knowledge_chunks', 'ai_business_rules',
        'channels', 'contacts', 'conversations', 'messages', 'ai_activity_log',
        'connected_apps', 'tool_call_audit', 'pending_ai_actions', 'media_assets',
        'ai_phone_numbers', 'ai_calls', 'ai_call_messages',
        'ai_calling_settings', 'ai_calling_devices', 'ai_call_schedules',
        'broadcast_campaigns'
      ];
    begin
      foreach t in array tenant_scoped_tables loop
        execute format('alter table %I enable row level security', t);
        execute format('alter table %I force row level security', t);
        execute format('drop policy if exists tenant_isolation on %I', t);
        execute format(
          'create policy tenant_isolation on %I using (workspace_id = app_current_workspace_id()) with check (workspace_id = app_current_workspace_id())',
          t
        );
      end loop;
    end $$;
  `);

  console.log("Applying workspaces specific policy...");
  await sql.query(`alter table workspaces enable row level security;`);
  await sql.query(`alter table workspaces force row level security;`);
  await sql.query(`drop policy if exists tenant_isolation on workspaces;`);
  await sql.query(`
    create policy tenant_isolation on workspaces
      using (id = app_current_workspace_id())
      with check (id = app_current_workspace_id());
  `);

  console.log("Applying connected_app_permissions RLS...");
  await sql.query(`alter table connected_app_permissions enable row level security;`);
  await sql.query(`alter table connected_app_permissions force row level security;`);
  await sql.query(`drop policy if exists tenant_isolation on connected_app_permissions;`);
  await sql.query(`
    create policy tenant_isolation on connected_app_permissions
      using (connected_app_id in (
        select id from connected_apps where workspace_id = app_current_workspace_id()
      ))
      with check (connected_app_id in (
        select id from connected_apps where workspace_id = app_current_workspace_id()
      ));
  `);

  console.log("Applying universal_connector_tools RLS...");
  await sql.query(`alter table universal_connector_tools enable row level security;`);
  await sql.query(`alter table universal_connector_tools force row level security;`);
  await sql.query(`drop policy if exists tenant_isolation on universal_connector_tools;`);
  await sql.query(`
    create policy tenant_isolation on universal_connector_tools
      using (connected_app_id in (
        select id from connected_apps where workspace_id = app_current_workspace_id()
      ))
      with check (connected_app_id in (
        select id from connected_apps where workspace_id = app_current_workspace_id()
      ));
  `);

  console.log("SUCCESS: All RLS policies successfully applied to Neon Postgres!");
}

main().catch((err) => {
  console.error("Error applying RLS:", err);
  process.exit(1);
});
