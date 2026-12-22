# Supabase Postgres Setup Guide

This project now uses the standard **`postgres` (`postgres-js`)** driver (`drizzle-orm/postgres-js`) with `prepare: false`, making it fully compatible with **Supabase Postgres** (both Transaction Pooler `:6543` and Session/Direct `:5432`).

## Step 1: Get your Supabase `DATABASE_URL`
1. Open your Supabase project → **Connect** → **ORMs / Connection string**.
2. Copy the **Transaction Pooler** URL (port `6543`) for runtime, e.g.:
   ```env
   DATABASE_URL="postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres"
   ```
   *(For running `drizzle-kit migrate` / schema pushes, you can temporarily use the **Session Pooler / Direct** URL on port `5432`.)*

## Step 2: Push schema & apply manual SQL migrations
```bash
npm run db:migrate
```
Then apply the manual SQL files (in order) in **Supabase SQL Editor** or via `psql`:
1. `db/migrations/manual/0001_row_level_security.sql`
2. `db/migrations/manual/0002_system_admin_rls.sql`
3. `db/migrations/manual/0003_platform_permissions_and_audit.sql`
4. `db/migrations/manual/0004_webrtc_signals.sql`

Or run the RLS helper script:
```bash
node scripts/apply-rls.js
```

## Step 3: Set required environment variables
Copy all required keys from `.env.example` into `.env.local` (and Vercel/hosting env settings):
- `DATABASE_URL` (your Supabase URL)
- `SESSION_SECRET`
- `ENCRYPTION_MASTER_KEY` *(keep the exact same value if migrating existing encrypted rows from Neon!)*
- `SUPER_ADMIN_EMAIL`
- `SUPER_ADMIN_DOMAIN`

## Important note about migrating existing data
If you want to keep existing accounts/stores/channels from Neon:
1. Export with `pg_dump "$OLD_NEON_URL" --no-owner --no-acl -Fc -f backup.dump`
2. Restore into Supabase with `pg_restore --no-owner --no-acl -d "$SUPABASE_URL" backup.dump`
3. Keep the **exact same `ENCRYPTION_MASTER_KEY`** so encrypted AI keys and channel tokens continue to decrypt.
