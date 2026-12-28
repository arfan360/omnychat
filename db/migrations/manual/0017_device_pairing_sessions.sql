-- 0017_device_pairing_sessions.sql
-- One-Click Auto Pairing (Zero-Token UX) — 5-minute TTL, single-use, encrypted token handoff

CREATE TABLE IF NOT EXISTS public.device_pairing_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_code text NOT NULL,
  poll_secret_hash text NOT NULL UNIQUE,
  device_type text NOT NULL CHECK (device_type IN ('desktop','android')),
  device_name text NOT NULL,
  os_platform text,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  approved_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  issued_token_enc text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','denied','consumed','expired')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS device_pairing_code_idx
  ON public.device_pairing_sessions (pair_code, status);

CREATE INDEX IF NOT EXISTS device_pairing_expires_idx
  ON public.device_pairing_sessions (expires_at);

ALTER TABLE public.device_pairing_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_admin_only ON public.device_pairing_sessions;
CREATE POLICY system_admin_only ON public.device_pairing_sessions
  FOR ALL
  USING (app_is_system_admin())
  WITH CHECK (app_is_system_admin());
