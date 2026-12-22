-- =====================================================================
-- 0004_webrtc_signals.sql
--
-- Persistent WebRTC signaling storage (SDP offer/answer, ICE candidates)
-- so peer-to-peer calling works reliably across server restarts and
-- multi-instance serverless deployments.
-- =====================================================================

create table if not exists webrtc_signals (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references ai_calls(id) on delete cascade,
  sender text not null,
  type text not null,
  data jsonb,
  timestamp_ms bigint not null,
  created_at timestamptz not null default now()
);

create index if not exists webrtc_signals_call_ts_idx
  on webrtc_signals (call_id, timestamp_ms);
create index if not exists webrtc_signals_created_idx
  on webrtc_signals (created_at);
