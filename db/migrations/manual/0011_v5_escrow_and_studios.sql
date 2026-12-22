-- =====================================================================
-- 0011_v5_escrow_and_studios.sql
--
-- Adds:
--   1. Reseller Automated Escrow & Commission Settlement ledger (`reseller_escrow_ledger`)
--   2. v5 Super-App Studio tables:
--        - `social_accounts` (10-platform unified OAuth hub)
--        - `scheduled_posts` (multi-platform content calendar & scheduler)
--        - `video_jobs` (video editing / auto-clipper / subtitle job queue)
--        - `web_projects` (AI Website Builder & in-browser Coding Studio projects)
--
-- Fully idempotent (IF NOT EXISTS) + RLS tenant_isolation on every table.
-- =====================================================================

-- 1. Reseller Automated Escrow & Commission Settlement Ledger
CREATE TABLE IF NOT EXISTS public.reseller_escrow_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  order_number text,
  order_amount_bdt numeric(12,2) NOT NULL DEFAULT 0,
  commission_percent numeric(5,2) NOT NULL DEFAULT 0,
  commission_amount_bdt numeric(12,2) NOT NULL DEFAULT 0,
  escrow_status text NOT NULL DEFAULT 'held', -- held | released | reversed | settled
  payout_reference text,
  note text,
  held_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reseller_escrow_ws_status_idx
  ON public.reseller_escrow_ledger (workspace_id, escrow_status);
CREATE INDEX IF NOT EXISTS reseller_escrow_reseller_idx
  ON public.reseller_escrow_ledger (workspace_id, reseller_id);
CREATE UNIQUE INDEX IF NOT EXISTS reseller_escrow_order_uniq_idx
  ON public.reseller_escrow_ledger (workspace_id, reseller_id, order_id)
  WHERE order_id IS NOT NULL;

-- 2. Unified 10-Platform Social Accounts Hub
CREATE TABLE IF NOT EXISTS public.social_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  platform text NOT NULL, -- facebook | instagram | whatsapp | youtube | tiktok | telegram | linkedin | x | pinterest | threads
  account_name text NOT NULL,
  external_account_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending', -- connected | pending | expired | error
  scopes text[] NOT NULL DEFAULT '{}',
  encrypted_token text,
  token_iv text,
  token_tag text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, platform, external_account_id)
);

CREATE INDEX IF NOT EXISTS social_accounts_ws_idx
  ON public.social_accounts (workspace_id, platform);

-- 3. Multi-Platform Content Calendar & Scheduled Posts
CREATE TABLE IF NOT EXISTS public.scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text,
  caption text NOT NULL,
  media_urls text[] NOT NULL DEFAULT '{}',
  platforms text[] NOT NULL DEFAULT '{}', -- e.g. ['facebook', 'instagram', 'youtube', 'tiktok']
  scheduled_at timestamptz NOT NULL,
  publish_status text NOT NULL DEFAULT 'draft', -- draft | scheduled | published | failed
  last_error text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scheduled_posts_ws_sched_idx
  ON public.scheduled_posts (workspace_id, publish_status, scheduled_at);

-- 4. AI Video Studio & Auto-Clipper Job Queue
CREATE TABLE IF NOT EXISTS public.video_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  job_type text NOT NULL DEFAULT 'auto_clip', -- auto_clip | subtitle | seo_package | trim_merge
  platform text NOT NULL DEFAULT 'youtube', -- youtube | tiktok | facebook | instagram
  aspect_ratio text NOT NULL DEFAULT '9:16', -- 9:16 | 16:9 | 1:1
  subtitle_lang text NOT NULL DEFAULT 'bn', -- bn | en | both | none
  source_url text,
  output_url text,
  duration_sec integer NOT NULL DEFAULT 0,
  credit_cost_bdt numeric(10,2) NOT NULL DEFAULT 0,
  script_and_seo jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued', -- queued | ready_draft | processing | completed | failed
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_jobs_ws_status_idx
  ON public.video_jobs (workspace_id, status, created_at DESC);

-- 5. AI Website Builder & In-Browser Coding Studio Projects
CREATE TABLE IF NOT EXISTS public.web_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  prompt text,
  custom_domain text,
  html_code text NOT NULL,
  files_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  catalog_synced boolean NOT NULL DEFAULT true,
  token_cost_bdt numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft', -- draft | published
  deployed_url text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, slug)
);

CREATE INDEX IF NOT EXISTS web_projects_ws_idx
  ON public.web_projects (workspace_id, updated_at DESC);

-- Enable RLS + tenant_isolation on all 5 new tables
DO $$
DECLARE
  t text;
  v5_tables text[] := ARRAY[
    'reseller_escrow_ledger',
    'social_accounts',
    'scheduled_posts',
    'video_jobs',
    'web_projects'
  ];
BEGIN
  FOREACH t IN ARRAY v5_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I USING (app_is_system_admin() OR workspace_id = app_current_workspace_id()) WITH CHECK (app_is_system_admin() OR workspace_id = app_current_workspace_id())',
      t
    );
  END LOOP;
END $$;
