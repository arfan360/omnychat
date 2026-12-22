-- =====================================================================
-- 0007_ecommerce_and_sms_tables.sql
--
-- Creates the 11 tables defined in db/schema.ecommerce.ts and
-- db/schema.sms.ts that were not yet present in SQL migration files.
-- Completely safe and idempotent (uses DO blocks for enums and
-- IF NOT EXISTS for every table and index).
-- =====================================================================

-- ─── SMS Accounting Enums ────────────────────────────────────────────────────

do $$ begin
  create type sms_transaction_type as enum (
    'SALE', 'PAYMENT', 'RETURN', 'CANCEL', 'DUE',
    'DELIVERY', 'ORDER', 'EXPENSE', 'OTHER', 'PERSONAL', 'UNKNOWN'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type sms_direction as enum ('INBOX', 'SENT');
exception when duplicate_object then null; end $$;

do $$ begin
  create type sms_confidence as enum ('HIGH', 'MEDIUM', 'LOW');
exception when duplicate_object then null; end $$;

do $$ begin
  create type sms_transaction_status as enum (
    'confirmed', 'needs_review', 'approved', 'rejected', 'ignored'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type sms_import_status as enum (
    'pending', 'running', 'paused', 'completed', 'failed'
  );
exception when duplicate_object then null; end $$;

-- ─── E-Commerce & OMS Tables (6) ─────────────────────────────────────────────

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  slug text not null,
  description text,
  price numeric(12, 2) not null,
  regular_price numeric(12, 2),
  stock_quantity integer not null default 100,
  images text[] not null default '{}'::text[],
  sizes text[] not null default '{}'::text[],
  colors text[] not null default '{}'::text[],
  category text default 'General',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_workspace_idx on products (workspace_id);
create unique index if not exists products_workspace_slug_idx on products (workspace_id, slug);
create index if not exists products_workspace_active_idx on products (workspace_id, is_active);

create table if not exists coupons (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  code text not null,
  discount_type text not null default 'percentage',
  discount_value numeric(10, 2) not null,
  min_order_amount numeric(10, 2) default 0,
  max_discount_amount numeric(10, 2),
  expiry_date timestamptz,
  usage_limit integer,
  usage_count integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists coupons_workspace_idx on coupons (workspace_id);
create unique index if not exists coupons_workspace_code_idx on coupons (workspace_id, code);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  order_number text not null,
  conversation_id uuid references conversations(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  channel_type text not null default 'facebook',
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  delivery_city text not null default 'Dhaka',
  status text not null default 'pending',
  subtotal numeric(12, 2) not null,
  discount numeric(12, 2) not null default 0,
  coupon_code text,
  delivery_fee numeric(10, 2) not null default 70,
  total_amount numeric(12, 2) not null,
  paid_amount numeric(12, 2) not null default 0,
  due_amount numeric(12, 2) not null default 0,
  payment_status text not null default 'unpaid',
  payment_method text not null default 'cod',
  courier_name text default 'steadfast',
  courier_consignment_id text,
  courier_tracking_code text,
  courier_status text,
  estimated_delivery_date text,
  customer_notes text,
  internal_notes text,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_workspace_idx on orders (workspace_id);
create unique index if not exists orders_order_number_idx on orders (workspace_id, order_number);
create index if not exists orders_phone_idx on orders (workspace_id, customer_phone);
create index if not exists orders_status_idx on orders (workspace_id, status);
create index if not exists orders_created_idx on orders (workspace_id, created_at);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  product_image text,
  quantity integer not null default 1,
  unit_price numeric(12, 2) not null,
  total_amount numeric(12, 2) not null,
  size text,
  color text
);
create index if not exists order_items_order_idx on order_items (order_id);

create table if not exists customer_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  author_user_id uuid references users(id) on delete set null,
  note_text text not null,
  created_at timestamptz not null default now()
);
create index if not exists customer_notes_contact_idx on customer_notes (workspace_id, contact_id);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  conversation_id uuid references conversations(id) on delete set null,
  name text not null,
  phone text,
  stage text not null default 'interested',
  deal_value numeric(12, 2),
  follow_up_date timestamptz,
  lost_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_workspace_idx on leads (workspace_id);
create index if not exists leads_stage_idx on leads (workspace_id, stage);
create index if not exists leads_follow_up_idx on leads (workspace_id, follow_up_date);

-- ─── SMS Accounting Tables (5) ───────────────────────────────────────────────

create table if not exists sms_import_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  device_id text,
  status sms_import_status not null default 'pending',
  total_found integer not null default 0,
  total_processed integer not null default 0,
  business_sms_found integer not null default 0,
  sales_found integer not null default 0,
  payments_found integer not null default 0,
  returns_found integer not null default 0,
  needs_review_count integer not null default 0,
  ignored_count integer not null default 0,
  last_processed_timestamp bigint,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists sms_import_sessions_workspace_idx on sms_import_sessions (workspace_id);

create table if not exists sms_transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  import_session_id uuid references sms_import_sessions(id) on delete set null,
  transaction_type sms_transaction_type not null,
  direction sms_direction not null,
  confidence sms_confidence not null,
  confidence_score numeric(4, 2),
  status sms_transaction_status not null default 'confirmed',
  needs_review boolean not null default false,
  total_amount numeric(14, 2),
  paid_amount numeric(14, 2),
  due_amount numeric(14, 2),
  return_amount numeric(14, 2),
  customer_name text,
  product_name text,
  quantity integer,
  unit_price numeric(14, 2),
  notes text,
  raw_parse_result jsonb not null default '{}'::jsonb,
  sms_date timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sms_transactions_workspace_idx on sms_transactions (workspace_id);
create index if not exists sms_transactions_workspace_date_idx on sms_transactions (workspace_id, sms_date);
create index if not exists sms_transactions_workspace_type_idx on sms_transactions (workspace_id, transaction_type);
create index if not exists sms_transactions_workspace_customer_idx on sms_transactions (workspace_id, customer_name);
create index if not exists sms_transactions_review_idx on sms_transactions (workspace_id, needs_review);

create table if not exists sms_transaction_sources (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references sms_transactions(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  sms_fingerprint text not null,
  direction sms_direction not null,
  sender text,
  receiver text,
  sms_timestamp bigint,
  sms_body text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists sms_transaction_sources_fingerprint_idx on sms_transaction_sources (sms_fingerprint);
create index if not exists sms_transaction_sources_transaction_idx on sms_transaction_sources (transaction_id);
create index if not exists sms_transaction_sources_workspace_idx on sms_transaction_sources (workspace_id);

create table if not exists sms_parser_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  sender_pattern text,
  body_pattern text not null,
  transaction_type sms_transaction_type not null,
  field_mappings jsonb not null default '{}'::jsonb,
  example_sms_body text,
  hit_count integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sms_parser_rules_workspace_idx on sms_parser_rules (workspace_id);

create table if not exists sms_filter_config (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  trusted_senders jsonb not null default '[]'::jsonb,
  custom_keywords jsonb not null default '[]'::jsonb,
  ignored_senders jsonb not null default '[]'::jsonb,
  auto_confirm_threshold numeric(3, 2) not null default 0.80,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists sms_filter_config_workspace_idx on sms_filter_config (workspace_id);
