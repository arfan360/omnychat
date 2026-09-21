-- =====================================================================
-- 0003_channels_conversations.sql
-- Omnichannel connections + unified inbox (conversations & messages).
-- =====================================================================

create table if not exists channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  channel_type text not null,      -- facebook | messenger | whatsapp | instagram | sms | telegram | email | website
  display_name text not null,
  external_account_id text,        -- e.g. Facebook Page ID
  -- Access tokens are encrypted the same way as AI provider keys (see 0002).
  encrypted_credentials text,
  credentials_iv text,
  credentials_tag text,
  status text not null default 'disconnected', -- disconnected | connected | error
  last_error text,
  last_synced_at timestamptz,
  ai_reply_enabled boolean not null default true,
  human_handoff_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, channel_type, external_account_id)
);

create index if not exists idx_channels_workspace on channels(workspace_id);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  channel_id uuid references channels(id) on delete set null,
  external_contact_id text not null, -- PSID / phone / handle depending on channel
  display_name text,
  avatar_url text,
  tags text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, channel_id, external_contact_id)
);

create index if not exists idx_contacts_workspace on contacts(workspace_id);

create type conversation_status as enum ('open', 'pending', 'resolved');
create type conversation_mode as enum ('ai', 'human', 'ai_and_human', 'paused');

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  channel_id uuid not null references channels(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  status conversation_status not null default 'open',
  mode conversation_mode not null default 'ai',
  assigned_agent_user_id uuid references auth.users(id),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_conversations_workspace on conversations(workspace_id);
create index if not exists idx_conversations_workspace_status on conversations(workspace_id, status);
create index if not exists idx_conversations_last_message on conversations(workspace_id, last_message_at desc);

create type sender_type as enum ('customer', 'ai', 'human', 'system');

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_type sender_type not null,
  sender_user_id uuid references auth.users(id), -- set when sender_type = 'human'
  content text not null,
  attachments jsonb not null default '[]'::jsonb,
  external_message_id text,
  delivery_status text not null default 'sent', -- queued | sent | delivered | failed
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation on messages(conversation_id, created_at);
create index if not exists idx_messages_workspace on messages(workspace_id);

-- Safe, human-readable log of what the AI did in a conversation
-- (never raw chain-of-thought — see lib/ai/agent.ts for enforcement).
create table if not exists ai_activity_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete cascade,
  action_label text not null,   -- e.g. "Checked product inventory"
  tool_name text,
  status text not null default 'success', -- success | failed | needs_approval
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_activity_workspace on ai_activity_log(workspace_id);

alter table channels enable row level security;
alter table contacts enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table ai_activity_log enable row level security;

create policy "members can read workspace channels"
  on channels for select using (is_workspace_member(workspace_id));
create policy "admins/owners can manage channels"
  on channels for all
  using (workspace_role_of(workspace_id) in ('owner','admin'))
  with check (workspace_role_of(workspace_id) in ('owner','admin'));

create policy "members can read workspace contacts"
  on contacts for select using (is_workspace_member(workspace_id));
create policy "members can manage workspace contacts"
  on contacts for all
  using (is_workspace_member(workspace_id))
  with check (is_workspace_member(workspace_id));

create policy "members can read workspace conversations"
  on conversations for select using (is_workspace_member(workspace_id));
create policy "members can manage workspace conversations"
  on conversations for all
  using (is_workspace_member(workspace_id))
  with check (is_workspace_member(workspace_id));

create policy "members can read workspace messages"
  on messages for select using (is_workspace_member(workspace_id));
create policy "members can insert workspace messages"
  on messages for insert with check (is_workspace_member(workspace_id));

create policy "members can read ai activity log"
  on ai_activity_log for select using (is_workspace_member(workspace_id));

create trigger trg_channels_updated_at
  before update on channels
  for each row execute function set_updated_at();
