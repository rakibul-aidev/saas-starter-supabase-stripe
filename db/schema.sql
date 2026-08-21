-- SaaS starter schema: profiles + subscriptions, with Row Level Security enforced at
-- the database level (not just checked in the Express app). Run this in the Supabase
-- SQL editor once, against a fresh project, before pointing the app at it.

-- ── profiles ──────────────────────────────────────────────────────────────────────
-- One row per auth.users row. Created server-side (service-role) at signup time in
-- src/routes/auth.js — regular users are never allowed to insert their own row, only
-- read/update it, so a client can't forge a profile for someone else's user id.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

-- No insert/delete policy on purpose: those only ever happen via the service-role
-- client (signup, account deletion), which bypasses RLS entirely.

-- ── subscriptions ────────────────────────────────────────────────────────────────
-- Tracks what Stripe thinks is true about each user's subscription. Only ever
-- written by the service-role client from src/routes/webhook.js — this is the
-- source of truth requireActiveSubscription.js reads from on every gated request.
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'incomplete', -- active | trialing | past_due | canceled | incomplete
  price_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_id_idx
  on public.subscriptions (user_id);

create unique index if not exists subscriptions_stripe_subscription_id_idx
  on public.subscriptions (stripe_subscription_id)
  where stripe_subscription_id is not null;

alter table public.subscriptions enable row level security;

drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions for select
  using (auth.uid() = user_id);

-- No insert/update/delete policy for regular users on purpose: subscription state
-- must only ever change in response to a verified Stripe webhook event, via the
-- service-role client, which bypasses RLS. A client-writable subscriptions table
-- would let a user grant themselves a paid plan for free.
