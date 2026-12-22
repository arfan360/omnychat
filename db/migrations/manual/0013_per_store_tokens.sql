-- 0013_per_store_tokens.sql
-- Enables per-store (per-merchant) independent token/coin mode and per-message cost.
-- Example: Rakib = 1000 coins & 2 coins/msg; Rafiq = 2000 coins & 5 coins/msg.

ALTER TABLE workspace_wallets
  ADD COLUMN IF NOT EXISTS token_system_override text NOT NULL DEFAULT 'inherit',
  ADD COLUMN IF NOT EXISTS custom_tokens_per_message integer;
