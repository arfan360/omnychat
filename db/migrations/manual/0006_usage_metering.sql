-- =====================================================================
-- 0006_usage_metering.sql
--
-- Adds Super-Admin-controlled Pay-Per-Reply metering config (5-20 poisha
-- per AI reply), per-workspace wallets, and an immutable usage ledger.
-- Safe and idempotent to run multiple times.
-- =====================================================================

create table if not exists platform_billing_config (
  id text primary key default 'default',
  metering_enabled boolean not null default false,
  billing_mode text not null default 'hybrid',
  zero_token_rate_bdt numeric(10, 4) not null default 0.0000,
  fast_rate_bdt numeric(10, 4) not null default 0.0500,
  balanced_rate_bdt numeric(10, 4) not null default 0.1000,
  power_rate_bdt numeric(10, 4) not null default 0.2000,
  voice_call_rate_per_min_bdt numeric(10, 4) not null default 1.0000,
  free_starter_credit_bdt numeric(12, 2) not null default 20.00,
  charge_when_own_key boolean not null default false,
  block_when_zero boolean not null default false,
  updated_by_email text,
  updated_at timestamptz not null default now()
);

insert into platform_billing_config (id)
values ('default')
on conflict (id) do nothing;

create table if not exists workspace_wallets (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  balance_bdt numeric(12, 4) not null default 20.0000,
  total_spent_bdt numeric(12, 4) not null default 0.0000,
  total_topup_bdt numeric(12, 4) not null default 20.0000,
  metering_override text not null default 'inherit',
  custom_rate_multiplier numeric(6, 2) not null default 1.00,
  updated_at timestamptz not null default now()
);

create table if not exists usage_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  conversation_id uuid,
  entry_type text not null,
  channel_type text not null default 'chat',
  tier text not null default 'balanced',
  provider text,
  model text,
  amount_bdt numeric(12, 4) not null,
  balance_after_bdt numeric(12, 4) not null,
  note text not null default '',
  idempotency_key text,
  created_at timestamptz not null default now()
);

create index if not exists usage_ledger_workspace_idx on usage_ledger (workspace_id);
create index if not exists usage_ledger_created_idx on usage_ledger (created_at);
create unique index if not exists usage_ledger_idempotency_idx on usage_ledger (idempotency_key);
