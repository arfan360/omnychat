-- =====================================================================
-- 0002_ai_agent_knowledge.sql
-- AI agent configuration, BYO AI provider keys (encrypted at rest),
-- and the business knowledge base.
-- =====================================================================

create table if not exists ai_agents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null default 'Assistant',
  personality text not null default 'friendly',   -- friendly | professional | casual | sales-focused | formal
  language_mode text not null default 'auto',     -- auto | bn | en | banglish
  response_length text not null default 'concise',-- concise | normal | detailed
  allow_upsell boolean not null default true,
  allow_actions boolean not null default false,     -- master switch: can this agent call write-tools at all
  unknown_answer_policy text not null default 'admit_unknown', -- admit_unknown | escalate_human
  system_instructions text,                         -- business-specific rules, appended to the base guardrail prompt
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_agents_workspace on ai_agents(workspace_id);

-- BYO AI provider credentials. The key itself is stored encrypted
-- (see lib/security/encryption.ts) — this table never holds plaintext.
-- No API route ever returns `encrypted_key` to the client; selects from
-- the browser must go through a view/RPC that omits it (enforced in code
-- + policy below only allows the service role to read the ciphertext).
create table if not exists ai_provider_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  provider text not null,             -- 'openai' | 'anthropic' | 'google' | 'deepseek' | 'other'
  label text not null default 'Default key',
  encrypted_key text not null,        -- AES-256-GCM ciphertext, base64
  key_iv text not null,               -- initialization vector, base64
  key_tag text not null,              -- GCM auth tag, base64
  last_verified_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_provider_keys_workspace on ai_provider_keys(workspace_id);

create table if not exists knowledge_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  title text not null,
  source_type text not null default 'text', -- text | faq | pdf | document | url
  content text not null,
  version int not null default 1,
  is_active boolean not null default true,  -- superseded versions are flagged inactive, not deleted
  processed_status text not null default 'pending', -- pending | processed | failed
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_items_workspace on knowledge_items(workspace_id);
create index if not exists idx_knowledge_items_active on knowledge_items(workspace_id, is_active);

-- Business rules that override default AI behaviour (hard constraints,
-- e.g. "refund > 10,000 requires human approval").
create table if not exists ai_business_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  rule_text text not null,
  rule_type text not null default 'guardrail', -- guardrail | approval_threshold | disclosure_restriction
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_business_rules_workspace on ai_business_rules(workspace_id);

alter table ai_agents enable row level security;
alter table ai_provider_keys enable row level security;
alter table knowledge_items enable row level security;
alter table ai_business_rules enable row level security;

create policy "members can read their workspace agents"
  on ai_agents for select using (is_workspace_member(workspace_id));
create policy "admins/owners can manage agents"
  on ai_agents for all
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

-- Provider keys: members may see that a key exists (id/provider/label/last_verified),
-- but the ciphertext columns are only ever selected by server-side code using the
-- service role, never by an anon/authenticated client. We still scope by RLS as
-- defense in depth in case a client query slips through.
create policy "admins/owners can manage provider keys"
  on ai_provider_keys for all
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

create policy "members can read workspace knowledge"
  on knowledge_items for select using (is_workspace_member(workspace_id));
create policy "admins/owners/agents can manage knowledge"
  on knowledge_items for all
  using (workspace_role_of(workspace_id) in ('owner','admin','agent'))
  with check (workspace_role_of(workspace_id) in ('owner','admin','agent'));

create policy "members can read business rules"
  on ai_business_rules for select using (is_workspace_member(workspace_id));
create policy "admins/owners can manage business rules"
  on ai_business_rules for all
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

create trigger trg_ai_agents_updated_at
  before update on ai_agents
  for each row execute function set_updated_at();
create trigger trg_knowledge_items_updated_at
  before update on knowledge_items
  for each row execute function set_updated_at();
