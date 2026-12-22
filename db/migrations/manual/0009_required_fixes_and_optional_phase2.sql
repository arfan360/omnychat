-- =====================================================================
-- 0009_required_fixes_and_optional_phase2.sql
--
-- Supabase SQL Editor-এ কপি-পেস্ট করে চালানোর জন্য প্রস্তুত।
-- সব কমান্ড idempotent (IF NOT EXISTS) — একাধিকবার চালালেও ক্ষতি নেই।
-- =====================================================================


-- =====================================================================
-- PART A: এখনই জরুরি (REQUIRED RIGHT NOW)
-- লাইভ Supabase চেক করে পাওয়া অনুপস্থিত কলাম ও ইনডেক্সসমূহ
-- =====================================================================

-- ১. [CRITICAL] conversations টেবিলে অনুপস্থিত snooze_until কলাম যোগ
--    (এটি ছাড়া /inbox, /api/inbox/snooze ও /api/cron/maintenance ক্র্যাশ করবে!)
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS snooze_until timestamptz;

-- ২. Snooze / Later ও Team Assignment ফাস্ট ইনডেক্স
CREATE INDEX IF NOT EXISTS conversations_snooze_idx
  ON public.conversations (workspace_id, snooze_until)
  WHERE snooze_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS conversations_assigned_agent_idx
  ON public.conversations (workspace_id, assigned_agent_user_id);

-- ৩. Webhook ডুপ্লিকেট মেসেজ রোধে DB-লেভেল Partial Unique Index
CREATE UNIQUE INDEX IF NOT EXISTS messages_workspace_external_msg_idx
  ON public.messages (workspace_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- ৪. ২৪ ঘণ্টার ডুপ্লিকেট/ফ্রড অর্ডার চেক দ্রুত করার ইনডেক্স
CREATE INDEX IF NOT EXISTS orders_workspace_phone_created_idx
  ON public.orders (workspace_id, customer_phone, created_at DESC);

-- ৫. Payment TrxID লুকআপ ফাস্ট ইনডেক্স (SSLCommerz + manual replay check)
CREATE INDEX IF NOT EXISTS subscription_payments_trx_id_idx
  ON public.subscription_payments (trx_id);

-- ৬. RLS Helper Functions ও সব টেবিলের policy ভেরিফিকেশন কুয়েরি (পড়ার জন্য)
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;


-- =====================================================================
-- PART B: Phase 2 / ভবিষ্যৎ ফিচারের জন্য অপশনাল কলাম ও টেবিল
-- (এগুলো এখনই রান করে রাখলেও বর্তমান কোড ভাঙবে না; Phase 2 কোড এলে
--  সাথে সাথে কাজ শুরু করবে।)
-- =====================================================================

-- Products: Net Profit (cost price), Stock Toggle, Guide Video & Bundles
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_price_bdt numeric(12,2),
  ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS low_stock_threshold integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS guide_video_url text,
  ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS bundle_rules jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Orders: Fraud, IP, Advance bKash/Nagad TrxID, Meta CAPI dedup, Pathao City/Zone
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_ip text,
  ADD COLUMN IF NOT EXISTS customer_address_hash text,
  ADD COLUMN IF NOT EXISTS risk_level text,
  ADD COLUMN IF NOT EXISTS advance_required_bdt numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS advance_paid_bdt numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS trx_id text,
  ADD COLUMN IF NOT EXISTS sender_number text,
  ADD COLUMN IF NOT EXISTS payment_screenshot_url text,
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS capi_purchase_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS courier_city_id integer,
  ADD COLUMN IF NOT EXISTS courier_zone_id integer,
  ADD COLUMN IF NOT EXISTS courier_area_id integer;

-- Contacts: Gender hint (স্যার/ম্যাম), Not-a-customer toggle, Cross-channel profile, 24h window
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS gender_hint text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS is_not_customer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_inbound_at timestamptz;

-- Messages: Quoted Reply support
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid;

-- SMS Transactions: bKash / Nagad TrxID auto-match readiness
ALTER TABLE public.sms_transactions
  ADD COLUMN IF NOT EXISTS trx_id text,
  ADD COLUMN IF NOT EXISTS sender_number text,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS matched_order_id uuid;

CREATE INDEX IF NOT EXISTS sms_transactions_trx_id_idx
  ON public.sms_transactions (workspace_id, trx_id)
  WHERE trx_id IS NOT NULL;

-- নতুন Phase 2 টেবিলসমূহ (সবগুলোতে workspace_id + RLS enabled + tenant_isolation policy)

CREATE TABLE IF NOT EXISTS public.customer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  primary_phone text,
  display_name text,
  gender_hint text NOT NULL DEFAULT 'unknown',
  memory_summary text,
  loyalty_points integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  subject text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'open', -- open | in_progress | resolved
  priority text NOT NULL DEFAULT 'normal', -- low | normal | high | urgent
  assigned_to_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  sla_due_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  request_type text NOT NULL DEFAULT 'exchange', -- return | exchange | refund
  reason text NOT NULL,
  requested_size text,
  photo_urls text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending', -- pending | approved | rejected | completed
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_name text,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  photo_urls text[] NOT NULL DEFAULT '{}',
  is_verified boolean NOT NULL DEFAULT false,
  is_approved boolean NOT NULL DEFAULT false,
  reward_points_awarded integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  customer_profile_id uuid REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  points_delta integer NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fraud_check_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  phone text NOT NULL,
  provider_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_orders integer NOT NULL DEFAULT 0,
  delivered_count integer NOT NULL DEFAULT 0,
  returned_count integer NOT NULL DEFAULT 0,
  cancelled_count integer NOT NULL DEFAULT 0,
  risk_score integer NOT NULL DEFAULT 20,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, phone)
);

CREATE TABLE IF NOT EXISTS public.ad_spend_daily (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  spend_date date NOT NULL,
  platform text NOT NULL DEFAULT 'facebook', -- facebook | tiktok | google
  amount_bdt numeric(12,2) NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, spend_date, platform)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL, -- assign | high_risk_order | ticket | low_stock | snooze_due
  title text NOT NULL,
  body text,
  link_url text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.unanswered_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  ask_count integer NOT NULL DEFAULT 1,
  resolved boolean NOT NULL DEFAULT false,
  last_asked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agent_instruction_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  instruction_text text NOT NULL,
  preview_result jsonb,
  status text NOT NULL DEFAULT 'draft', -- draft | approved | rolled_back
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS + tenant_isolation on all new Phase 2 tables
DO $$
DECLARE
  t text;
  new_tables text[] := ARRAY[
    'customer_profiles', 'support_tickets', 'return_requests',
    'product_reviews', 'loyalty_ledger', 'fraud_check_cache',
    'ad_spend_daily', 'notifications', 'unanswered_questions',
    'agent_instruction_versions'
  ];
BEGIN
  FOREACH t IN ARRAY new_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I USING (app_is_system_admin() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_system_admin() OR workspace_id = app_current_workspace_id())',
      t
    );
  END LOOP;
END $$;
