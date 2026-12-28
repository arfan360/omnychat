-- 0014_phase2_unified_auth_and_admin_api.sql
-- Phase 2:
--   1. Unified Auth refresh tokens (hashed SHA-256 only, expiry + revocation)
--   2. Per-workspace immediate-effect `allow_admin_api` toggle (default FALSE)
--   3. Per-workspace `daily_ai_quota` & atomic `admin_api_daily_usage` counter

-- 1. Workspaces: Dual API control columns
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS allow_admin_api boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS daily_ai_quota integer NOT NULL DEFAULT 50 CHECK (daily_ai_quota >= 1 AND daily_ai_quota <= 100000);

-- 2. Hashed, revocable Refresh Tokens for mobile/desktop Bearer Auth
CREATE TABLE IF NOT EXISTS public.auth_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  device_label text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_refresh_tokens_user_idx
  ON public.auth_refresh_tokens (user_id);

CREATE INDEX IF NOT EXISTS auth_refresh_tokens_active_idx
  ON public.auth_refresh_tokens (token_hash)
  WHERE revoked_at IS NULL;

ALTER TABLE public.auth_refresh_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_admin_only ON public.auth_refresh_tokens;
CREATE POLICY system_admin_only ON public.auth_refresh_tokens
  FOR ALL
  USING (app_is_system_admin())
  WITH CHECK (app_is_system_admin());

-- 3. Atomic daily usage counter for Admin-shared API requests
CREATE TABLE IF NOT EXISTS public.admin_api_daily_usage (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  usage_date date NOT NULL DEFAULT CURRENT_DATE,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, usage_date)
);

ALTER TABLE public.admin_api_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_api_daily_usage FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.admin_api_daily_usage;
CREATE POLICY tenant_isolation ON public.admin_api_daily_usage
  FOR ALL
  USING (app_is_system_admin() OR (workspace_id = app_current_workspace_id()))
  WITH CHECK (app_is_system_admin() OR (workspace_id = app_current_workspace_id()));
