-- =====================================================================
-- 0010_phase3_tables.sql
-- Phase 3 tables + indexes + RLS tenant_isolation policies
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.courier_area_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  area_name text NOT NULL,
  courier_name text NOT NULL,
  total_shipped integer NOT NULL DEFAULT 0,
  delivered_count integer NOT NULL DEFAULT 0,
  returned_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, area_name, courier_name)
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restock_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  current_stock integer NOT NULL DEFAULT 0,
  suggested_qty integer NOT NULL DEFAULT 20,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.live_commerce_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  fb_post_id text,
  trigger_keyword text NOT NULL DEFAULT 'sold',
  product_code_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  orders_created_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.resellers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL,
  email text,
  commission_percent numeric(5,2) NOT NULL DEFAULT 10.00,
  total_earned_bdt numeric(12,2) NOT NULL DEFAULT 0,
  total_paid_bdt numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  service_name text NOT NULL,
  booking_at timestamptz NOT NULL,
  advance_amount_bdt numeric(10,2) NOT NULL DEFAULT 0,
  trx_id text,
  status text NOT NULL DEFAULT 'confirmed',
  reminder_sent boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.feature_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL DEFAULT 'feature',
  status text NOT NULL DEFAULT 'submitted',
  votes_count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_profiles_ws_idx ON public.customer_profiles (workspace_id);
CREATE INDEX IF NOT EXISTS customer_profiles_phone_idx ON public.customer_profiles (workspace_id, primary_phone);
CREATE INDEX IF NOT EXISTS support_tickets_ws_idx ON public.support_tickets (workspace_id, status);
CREATE INDEX IF NOT EXISTS return_requests_ws_idx ON public.return_requests (workspace_id, status);
CREATE INDEX IF NOT EXISTS product_reviews_ws_idx ON public.product_reviews (workspace_id);
CREATE INDEX IF NOT EXISTS notifications_ws_user_idx ON public.notifications (workspace_id, user_id, is_read);

DO $$
DECLARE
  t text;
  p3_tables text[] := ARRAY[
    'courier_area_stats', 'suppliers', 'restock_alerts',
    'live_commerce_sessions', 'resellers', 'service_bookings',
    'feature_requests'
  ];
BEGIN
  FOREACH t IN ARRAY p3_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I USING (app_is_system_admin() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_system_admin() OR workspace_id = app_current_workspace_id())',
      t
    );
  END LOOP;
END $$;
