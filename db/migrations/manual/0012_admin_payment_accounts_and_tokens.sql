-- 0012_admin_payment_accounts_and_tokens.sql
-- Adds Super Admin-managed manual payment accounts (bKash/Nagad/Rocket/Bank)
-- and the strict Token Quota System (auto-pause when token_balance < tokens_per_message,
-- auto-resume on 1-click admin approval).

ALTER TABLE platform_billing_config
  ADD COLUMN IF NOT EXISTS manual_bkash_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manual_nagad_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manual_rocket_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manual_bank_info text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manual_payment_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS token_system_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tokens_per_message integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS starter_tokens integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS tokens_per_bdt integer NOT NULL DEFAULT 10;

ALTER TABLE workspace_wallets
  ADD COLUMN IF NOT EXISTS token_balance integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS total_tokens_granted integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS total_tokens_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS token_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS token_paused_reason text;

ALTER TABLE subscription_payments
  ADD COLUMN IF NOT EXISTS requested_tokens integer;
