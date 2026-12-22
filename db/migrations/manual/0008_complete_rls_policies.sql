-- =====================================================================
-- 0008_complete_rls_policies.sql
--
-- Adds missing RLS tenant_isolation policies for all 27 tables that
-- had ROW LEVEL SECURITY enabled without policies, so every one of the
-- 51 public tables is fail-closed for non-superuser/PostgREST access.
--
-- NOTE: Does NOT set FORCE ROW LEVEL SECURITY on legacy bare-db routes
-- yet so existing Drizzle server queries running as DB owner continue to
-- work while routes are incrementally wrapped in withTenantContext().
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
  ws_tables text[] := array[
    'ai_call_schedules', 'ai_calling_devices', 'ai_calling_settings',
    'ai_voice_contacts', 'automation_rules', 'broadcast_campaigns',
    'canned_replies', 'coupons', 'customer_notes', 'knowledge_chunks',
    'leads', 'orders', 'products', 'sms_filter_config',
    'sms_import_sessions', 'sms_parser_rules', 'sms_transaction_sources',
    'sms_transactions', 'subscription_payments', 'usage_ledger',
    'workspace_branding', 'workspace_wallets'
  ];
begin
  foreach t in array ws_tables loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('alter table %I enable row level security', t);
      execute format('drop policy if exists tenant_isolation on %I', t);
      execute format(
        'create policy tenant_isolation on %I using (app_is_system_admin() or workspace_id = app_current_workspace_id()) with check (app_is_system_admin() or workspace_id = app_current_workspace_id())',
        t
      );
    end if;
  end loop;
end $$;

-- Child table: order_items (scoped via parent orders.workspace_id)
do $$
begin
  if to_regclass('public.order_items') is not null then
    alter table order_items enable row level security;
    drop policy if exists tenant_isolation on order_items;
    create policy tenant_isolation on order_items
      using (
        app_is_system_admin()
        or order_id in (select id from orders where workspace_id = app_current_workspace_id())
      )
      with check (
        app_is_system_admin()
        or order_id in (select id from orders where workspace_id = app_current_workspace_id())
      );
  end if;
end $$;

-- Child table: webrtc_signals (scoped via parent ai_calls.workspace_id)
do $$
begin
  if to_regclass('public.webrtc_signals') is not null then
    alter table webrtc_signals enable row level security;
    drop policy if exists tenant_isolation on webrtc_signals;
    create policy tenant_isolation on webrtc_signals
      using (
        app_is_system_admin()
        or call_id in (select id from ai_calls where workspace_id = app_current_workspace_id())
      )
      with check (
        app_is_system_admin()
        or call_id in (select id from ai_calls where workspace_id = app_current_workspace_id())
      );
  end if;
end $$;

-- System/global tables: fail-closed except system admin transactions
do $$
declare
  t text;
  sys_tables text[] := array['platform_billing_config', 'subscription_plans', 'users'];
begin
  foreach t in array sys_tables loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('alter table %I enable row level security', t);
      execute format('drop policy if exists system_admin_only on %I', t);
      execute format(
        'create policy system_admin_only on %I using (app_is_system_admin()) with check (app_is_system_admin())',
        t
      );
    end if;
  end loop;
end $$;
