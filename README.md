# SaaS Starter Kit — Supabase Auth + Postgres + Stripe Payments

A real, sellable full-stack SaaS foundation: user auth, a Postgres database with row-level security, and Stripe-powered subscription billing — the exact stack ("Next.js/Node + Postgres + Stripe + Vercel/Supabase") that 2026's AI-SaaS tutorials converge on. Built to close a gap in our own case studies, where prior builds (`ai-powered-chatbot`, the GoHighLevel toolkit) explicitly disclaimed "no database, auth, or payment claims." This repo is that missing piece.

> **Application logic is verified: `npm install` succeeds and `npm test` passes 7/7 (Node's built-in test runner, against fake Stripe/Supabase clients — no live accounts involved). It has *not* been run against a real Supabase project or Stripe account — see `docs/HANDOVER.md` for the exact verified-vs-not breakdown and a manual go-live checklist.**

## What this is

A minimal but complete Express.js backend that:
- Signs users up and logs them in via **Supabase Auth** (email/password), issuing/verifying Supabase JWTs
- Stores app data in **Supabase Postgres**, with **Row Level Security (RLS)** policies so users can only ever see their own rows — not just an app-layer check, enforced at the database level
- Creates **Stripe Checkout Sessions** for subscription signup, and a **Stripe webhook handler** that keeps a `subscriptions` table in sync with what Stripe actually thinks is true (active, past_due, canceled)
- Gates protected routes behind an `requireActiveSubscription` middleware, so "pay to unlock" actually works server-side, not just hidden in the frontend

## Stack

| Layer | Tool |
|---|---|
| Auth | Supabase Auth (email/password, JWT-based sessions) |
| Database | Supabase Postgres, Row Level Security policies (`db/schema.sql`) |
| Payments | Stripe Checkout + Billing (subscriptions), webhook-driven state sync |
| Backend | Node.js, Express |
| Client SDKs | `@supabase/supabase-js`, `stripe` (official Node SDK) |

## Project layout

```
saas-starter-supabase-stripe/
├── server.js                       # Express app, route wiring
├── src/
│   ├── lib/
│   │   ├── supabaseClient.js       # Supabase client (service-role, server-side)
│   │   └── stripeClient.js         # Stripe client
│   ├── routes/
│   │   ├── auth.js                 # /auth/signup, /auth/login, /auth/logout
│   │   ├── checkout.js             # /billing/checkout — creates a Checkout Session
│   │   └── webhook.js              # /billing/webhook — Stripe event handler
│   └── middleware/
│       ├── requireAuth.js          # Verifies Supabase JWT on protected routes
│       └── requireActiveSubscription.js  # Blocks access unless subscription is active
├── db/
│   └── schema.sql                  # profiles + subscriptions tables, RLS policies
├── tests/
│   ├── fake_stripe.js              # In-memory fake Stripe API for webhook/checkout tests
│   ├── checkout.test.js
│   └── webhook.test.js
├── .env.example
├── package.json
└── docs/
    └── HANDOVER.md                 # What's verified, what isn't, exact setup steps
```

## Setup (once you have real Supabase + Stripe accounts)

1. Create a Supabase project (free tier is enough to start) at supabase.com, then run `db/schema.sql` in the SQL editor.
2. Create a Stripe account, create one or more Products/Prices for your subscription tiers.
3. Copy `.env.example` to `.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`.
4. `npm install`
5. `npm run dev` — starts the Express server on port 3000.
6. Point a Stripe CLI listener (`stripe listen --forward-to localhost:3000/billing/webhook`) at the webhook route during local development.

## What a client gets

- A real login/signup system, not a mockup — enforced at the database level via RLS, so a bug in the app code can't leak another user's data.
- Working subscription billing: Checkout Session creation, webhook-driven status sync, and a route-protection middleware that actually checks subscription status server-side.
- A clean starting point for a real SaaS product — swap in your own product tables, keep the auth/billing skeleton.

See `docs/HANDOVER.md` for the honest verified-vs-not breakdown before using this on a paid engagement.

---

*Built by Rakibul Hasan · AI Automation & Full-Stack Development · rakibul.ai.work@gmail.com · github.com/rakibul-aidev*
