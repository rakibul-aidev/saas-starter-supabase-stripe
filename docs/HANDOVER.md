# Handover — what's verified vs. what still needs a real account

Honest status as of 2026-08-20. This repo has **not** been connected to a live
Supabase project or a live Stripe account — everything below is checked either by
actually running the code against fakes, or by static review. Read this before using
it on a paid engagement.

## Verified by actually running the code

- `npm install` completes cleanly, 0 vulnerabilities (81 packages).
- `npm test` (`node --test tests/*.test.js`) — **7/7 tests pass.** Ran on 2026-08-20
  against Node v22.22.2. Specifically:
  - `POST /billing/checkout` returns 401 with no bearer token.
  - `POST /billing/checkout` builds a Stripe Checkout Session with `mode: subscription`,
    the signed-in user's email as `customer_email`, and their Supabase user id as
    `client_reference_id` — the exact fields the webhook handler later depends on.
  - `POST /billing/checkout` respects an explicit `priceId` in the request body over
    the `STRIPE_PRICE_ID` env default.
  - `POST /billing/webhook` returns 400 when Stripe's signature check fails.
  - `checkout.session.completed` fetches the real subscription object and writes a
    correct `subscriptions` row (user id, Stripe ids, status, price, period end).
  - `customer.subscription.updated` finds the existing row by
    `stripe_subscription_id` and updates its status (tested going `active` → `past_due`).
  - An unhandled event type still returns 200, as Stripe's retry behavior requires.
- `server.js` boots standalone (`node -e "require('./server.js')..."`) and
  `GET /health` responds `{"ok":true}` with **no** Supabase/Stripe env vars set at
  all — confirms nothing touches those credentials at import time, only when a
  route that needs them is actually hit.
- The Stripe webhook route is wired with `express.raw({ type: 'application/json' })`
  *before* the global `express.json()` parser is applied — verified by reading
  `server.js` and by the webhook tests passing (a JSON-parsed-then-reserialized body
  would fail every one of Stripe's real signature checks).

## How the tests achieve this without a live account

`tests/fake_stripe.js` is a small in-memory stand-in for the three Stripe SDK calls
this app makes (`checkout.sessions.create`, `subscriptions.retrieve`,
`webhooks.constructEvent`), injected via `setStripeClientForTesting()`
(`src/lib/stripeClient.js`). Each test file also builds a minimal fake Supabase
admin client covering only the calls `requireAuth.js` and `webhook.js` actually make
(`auth.getUser`, `.from('subscriptions').upsert/select`), injected via
`setSupabaseAdminClientForTesting()` (`src/lib/supabaseClient.js`, added in this
pass alongside `getSupabasePublicClient()` for the signup/login routes).

This proves the **application logic** is correct — request shapes, response codes,
what gets written where, signature-failure handling. It does **not** prove that a
real Supabase project or Stripe account will behave identically; that only gets
proven by pointing this at real test-mode credentials.

## Not yet verified — needs a real Supabase project + Stripe test account

- `db/schema.sql` has never been run against an actual Postgres instance. The SQL is
  standard Supabase RLS patterns (matches what's in the Supabase docs), but it has
  not been executed, so a typo or Supabase-specific syntax issue can't be ruled out
  until it's run once in the SQL editor.
- `POST /auth/signup` and `POST /auth/login` (`src/routes/auth.js`) have no
  automated tests. They're straightforward wrappers around
  `supabase.auth.signUp` / `signInWithPassword`, but "straightforward" isn't the
  same as "verified" — smoke-test both against a real (free-tier) Supabase project
  before relying on them.
- `POST /auth/logout`'s server-side revocation (`admin.auth.admin.signOut`) depends
  on the installed `@supabase/supabase-js` version exposing that method. If it
  doesn't, logout silently degrades to "the client should discard its token" — the
  route still returns 200 either way, so this needs a manual check against whatever
  supabase-js version actually gets installed at deploy time.
- The full webhook flow has not been exercised against a real Stripe webhook
  (e.g. via `stripe trigger checkout.session.completed` with the Stripe CLI). The
  fake covers the code path; it can't catch a mismatch between what real Stripe
  sends and what the fake was told to send.
- No load, concurrency, or RLS-bypass testing has been done. In particular: RLS
  policies restrict `select`/`update` for regular (anon/user-JWT) clients, but every
  write in this app happens through the service-role client, which bypasses RLS by
  design — the policies were reviewed by reading, not proven by attempting (and
  failing) an unauthorized write from a non-admin client.

## Before a client goes live with this

1. Create a real Supabase project, run `db/schema.sql` in the SQL editor, confirm
   both tables and their RLS policies show up as expected.
2. Create a Stripe account (test mode first), create a Product/Price, fill in
   `.env` from `.env.example`.
3. Run `stripe listen --forward-to localhost:3000/billing/webhook`, then walk the
   full flow by hand once: signup → login → checkout → complete payment in Stripe's
   test checkout → confirm the `subscriptions` row appears → hit
   `GET /app/dashboard` with the session token and confirm it now succeeds.
4. Only after that manual pass, consider this "production-verified" rather than
   "logic-verified."
