-- =====================================================================
-- 0005_marketplace_growth.sql
--
-- Adds dynamic SaaS subscription plans, payment/upgrade requests (with
-- idempotency), inbox canned replies, Comment-to-DM / follow-up automation
-- rules, and white-label workspace branding.
-- =====================================================================

create table if not exists subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  price_bdt numeric(10,2) not null default 0,
  monthly_messages_limit integer not null default 500,
  monthly_calls_limit integer not null default 30,
  max_channels integer not null default 2,
  max_agents integer not null default 1,
  description text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists subscription_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  requested_by_email text not null,
  plan_slug text not null,
  amount_bdt numeric(12,2) not null,
  payment_method text not null default 'bkash',
  sender_number text,
  trx_id text not null,
  idempotency_key text not null unique,
  status text not null default 'pending',
  admin_note text,
  decided_by_email text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists subscription_payments_workspace_idx on subscription_payments (workspace_id);
create index if not exists subscription_payments_status_idx on subscription_payments (status);

create table if not exists canned_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  shortcut text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists canned_replies_ws_shortcut_idx on canned_replies (workspace_id, shortcut);
create index if not exists canned_replies_workspace_idx on canned_replies (workspace_id);

create table if not exists automation_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  channel_type text not null default 'all',
  trigger_type text not null default 'comment_keyword',
  trigger_keyword text,
  reply_template text not null,
  delay_minutes integer not null default 0,
  is_active boolean not null default true,
  hit_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automation_rules_workspace_idx on automation_rules (workspace_id);

create table if not exists workspace_branding (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  brand_name text not null default 'Omnichat',
  primary_color text not null default '#0f172a',
  logo_url text,
  welcome_message text not null default 'আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?',
  widget_position text not null default 'bottom-right',
  show_powered_by boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists workspace_branding_ws_idx on workspace_branding (workspace_id);

-- Seed default SaaS plans (idempotent)
insert into subscription_plans (slug, name, price_bdt, monthly_messages_limit, monthly_calls_limit, max_channels, max_agents, description, sort_order)
values
  ('free', 'ফ্রি ট্রায়াল (Free)', 0, 500, 30, 2, 1, 'ছোট শুরু করার জন্য ওয়েবসাইট চ্যাট ও বেসিক AI অ্যাসিস্ট্যান্ট।', 1),
  ('pro', 'প্রো বিজনেস (Pro)', 1490, 10000, 300, 6, 5, 'মাঝারি ব্যবসার জন্য মাল্টি-চ্যানেল, অটোমেশন, কুরিয়ার ও AI ভয়েস কল।', 2),
  ('enterprise', 'এন্টারপ্রাইজ (Enterprise)', 3990, 100000, 2000, 25, 25, 'বড় টিম, আনলিমিটেড প্রায়োরিটি সাপোর্ট, হোয়াইট-লেবেল ও ফুল API অ্যাক্সেস।', 3)
on conflict (slug) do nothing;
