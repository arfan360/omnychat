-- 0016_phase4_push_and_approvals.sql
-- Phase 4: Real VAPID Web Push Subscriptions & 4-Step Approval Fallback Audit Log

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  device_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_workspace_idx
  ON public.push_subscriptions (workspace_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.push_subscriptions;
CREATE POLICY tenant_isolation ON public.push_subscriptions
  FOR ALL
  USING (app_is_system_admin() OR (workspace_id = app_current_workspace_id()))
  WITH CHECK (app_is_system_admin() OR (workspace_id = app_current_workspace_id()));

CREATE TABLE IF NOT EXISTS public.task_approval_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.agent_tasks(id) ON DELETE CASCADE,
  step_order integer NOT NULL CHECK (step_order BETWEEN 1 AND 4),
  channel text NOT NULL CHECK (channel IN ('webrtc_push','local_sim','twilio_backup','in_app_push')),
  status text NOT NULL CHECK (status IN ('attempted','delivered','skipped','unavailable','failed','answered','timed_out')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS task_approval_attempts_task_idx
  ON public.task_approval_attempts (task_id, step_order);

CREATE INDEX IF NOT EXISTS task_approval_attempts_workspace_idx
  ON public.task_approval_attempts (workspace_id, created_at DESC);

ALTER TABLE public.task_approval_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_approval_attempts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.task_approval_attempts;
CREATE POLICY tenant_isolation ON public.task_approval_attempts
  FOR ALL
  USING (app_is_system_admin() OR (workspace_id = app_current_workspace_id()))
  WITH CHECK (app_is_system_admin() OR (workspace_id = app_current_workspace_id()));

-- Safely register approval attempts with Supabase Realtime when available
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.task_approval_attempts;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
