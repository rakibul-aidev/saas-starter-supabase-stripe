const test = require('node:test');
const assert = require('node:assert/strict');

const { setStripeClientForTesting } = require('../src/lib/stripeClient');
const { setSupabaseAdminClientForTesting } = require('../src/lib/supabaseClient');
const { createFakeStripeClient } = require('./fake_stripe');

// Minimal fake Supabase admin client covering only what webhook.js touches:
// from('subscriptions').upsert(...) and from('subscriptions').select().eq().maybeSingle().
// Keeps an in-memory table so tests can assert on what actually got written.
function createFakeSupabaseAdminClient() {
  const subscriptions = [];

  return {
    _subscriptions: subscriptions,
    from(table) {
      assert.equal(table, 'subscriptions');
      return {
        upsert: async (row) => {
          const idx = subscriptions.findIndex(
            (s) => s.stripe_subscription_id === row.stripe_subscription_id
          );
          if (idx >= 0) subscriptions[idx] = { ...subscriptions[idx], ...row };
          else subscriptions.push(row);
          return { error: null };
        },
        select: () => ({
          eq: (col, value) => ({
            maybeSingle: async () => {
              const row = subscriptions.find((s) => s[col] === value);
              return { data: row ? { user_id: row.user_id } : null, error: null };
            },
          }),
        }),
      };
    },
  };
}

async function startTestServer() {
  process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_fake';
  delete require.cache[require.resolve('../server')];
  const app = require('../server');
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('POST /billing/webhook rejects a request with a bad signature', async () => {
  setStripeClientForTesting(createFakeStripeClient({ verifySignature: () => false }));
  setSupabaseAdminClientForTesting(createFakeSupabaseAdminClient());

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 'bad-sig' },
      body: JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } }),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('checkout.session.completed creates a subscriptions row from the real subscription object', async () => {
  const fakeSubscription = {
    id: 'sub_123',
    customer: 'cus_123',
    status: 'active',
    items: { data: [{ price: { id: 'price_fake' } }] },
    current_period_end: 1700000000,
  };
  const fakeStripe = createFakeStripeClient({
    subscription: fakeSubscription,
    verifySignature: () => true,
  });
  const fakeSupabase = createFakeSupabaseAdminClient();
  setStripeClientForTesting(fakeStripe);
  setSupabaseAdminClientForTesting(fakeSupabase);

  const event = {
    type: 'checkout.session.completed',
    data: { object: { client_reference_id: 'user_abc', subscription: 'sub_123' } },
  };

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 'good-sig' },
      body: JSON.stringify(event),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.received, true);
    assert.equal(fakeStripe.calls.subscriptionsRetrieve[0], 'sub_123');

    assert.equal(fakeSupabase._subscriptions.length, 1);
    const row = fakeSupabase._subscriptions[0];
    assert.equal(row.user_id, 'user_abc');
    assert.equal(row.stripe_subscription_id, 'sub_123');
    assert.equal(row.status, 'active');
    assert.equal(row.price_id, 'price_fake');
  } finally {
    server.close();
  }
});

test('customer.subscription.updated looks up the existing row by stripe_subscription_id and updates status', async () => {
  const fakeStripe = createFakeStripeClient({ verifySignature: () => true });
  const fakeSupabase = createFakeSupabaseAdminClient();
  // Seed an existing row, as if checkout.session.completed had already run.
  fakeSupabase._subscriptions.push({
    user_id: 'user_abc',
    stripe_subscription_id: 'sub_123',
    status: 'active',
  });
  setStripeClientForTesting(fakeStripe);
  setSupabaseAdminClientForTesting(fakeSupabase);

  const event = {
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_123',
        customer: 'cus_123',
        status: 'past_due',
        items: { data: [{ price: { id: 'price_fake' } }] },
        current_period_end: 1700000000,
      },
    },
  };

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 'good-sig' },
      body: JSON.stringify(event),
    });
    assert.equal(res.status, 200);

    assert.equal(fakeSupabase._subscriptions.length, 1);
    assert.equal(fakeSupabase._subscriptions[0].status, 'past_due');
    assert.equal(fakeSupabase._subscriptions[0].user_id, 'user_abc');
  } finally {
    server.close();
  }
});

test('an unhandled event type still returns 200 (Stripe expects an ack)', async () => {
  setStripeClientForTesting(createFakeStripeClient({ verifySignature: () => true }));
  setSupabaseAdminClientForTesting(createFakeSupabaseAdminClient());

  const event = { type: 'payment_intent.created', data: { object: {} } };

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 'good-sig' },
      body: JSON.stringify(event),
    });
    assert.equal(res.status, 200);
  } finally {
    server.close();
  }
});
