-- 0015_phase3_agent_tasks_and_realtime.sql
-- Phase 3: Realtime Agent Tasks, Approval Queue & Desktop Companion Registry

CREATE TABLE IF NOT EXISTS public.agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  command text NOT NULL,
  task_type text NOT NULL DEFAULT 'general',
  target_device text NOT NULL DEFAULT 'desktop',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','pending_approval','approved','running','completed','denied','cancelled','expired_no_action','failed')),
  requires_approval boolean NOT NULL DEFAULT false,
  audio_mode text NOT NULL DEFAULT 'local' CHECK (audio_mode IN ('local','call')),
  approval_channel text,
  result_summary text,
  screenshot_data_url text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_tasks_workspace_created_idx
  ON public.agent_tasks (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_tasks_workspace_status_idx
  ON public.agent_tasks (workspace_id, status);

ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_tasks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.agent_tasks;
CREATE POLICY tenant_isolation ON public.agent_tasks
  FOR ALL
  USING (app_is_system_admin() OR (workspace_id = app_current_workspace_id()))
  WITH CHECK (app_is_system_admin() OR (workspace_id = app_current_workspace_id()));

CREATE TABLE IF NOT EXISTS public.desktop_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  device_name text NOT NULL DEFAULT 'Windows PC',
  os_platform text NOT NULL DEFAULT 'win32',
  audio_mode text NOT NULL DEFAULT 'local' CHECK (audio_mode IN ('local','call')),
  mic_muted boolean NOT NULL DEFAULT false,
  kill_switch_active boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'online' CHECK (status IN ('online','offline','busy')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS desktop_devices_workspace_name_idx
  ON public.desktop_devices (workspace_id, device_name);

ALTER TABLE public.desktop_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.desktop_devices FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.desktop_devices;
CREATE POLICY tenant_isolation ON public.desktop_devices
  FOR ALL
  USING (app_is_system_admin() OR (workspace_id = app_current_workspace_id()))
  WITH CHECK (app_is_system_admin() OR (workspace_id = app_current_workspace_id()));

-- Safely register agent_tasks & desktop_devices with Supabase Realtime publication (when available)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_tasks;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.desktop_devices;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
