const test = require('node:test');
const assert = require('node:assert/strict');

const { setStripeClientForTesting } = require('../src/lib/stripeClient');
const { setSupabaseAdminClientForTesting } = require('../src/lib/supabaseClient');
const { createFakeStripeClient } = require('./fake_stripe');

// Minimal fake Supabase admin client: only implements what requireAuth.js calls
// (auth.getUser) for these tests, returning a fixed user for any bearer token.
function createFakeSupabaseAdminClient({ user } = {}) {
  return {
    auth: {
      getUser: async (token) => {
        if (!token) return { data: { user: null }, error: { message: 'no token' } };
        return { data: { user: user || { id: 'user_123', email: 'founder@example.com' } }, error: null };
      },
    },
  };
}

async function startTestServer() {
  // Required so server.js doesn't throw immediately on module load if anything reads
  // env at require-time (it doesn't today, but this keeps the test robust to that).
  process.env.STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID || 'price_fake';
  delete require.cache[require.resolve('../server')];
  const app = require('../server');
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('POST /billing/checkout returns 401 without a bearer token', async () => {
  setStripeClientForTesting(createFakeStripeClient());
  setSupabaseAdminClientForTesting(createFakeSupabaseAdminClient());

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/checkout`, { method: 'POST' });
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});

test('POST /billing/checkout creates a Stripe Checkout Session for the signed-in user', async () => {
  const fakeStripe = createFakeStripeClient({
    checkoutSession: { id: 'cs_test_123', url: 'https://checkout.stripe.com/pay/cs_test_123' },
  });
  setStripeClientForTesting(fakeStripe);
  setSupabaseAdminClientForTesting(
    createFakeSupabaseAdminClient({ user: { id: 'user_abc', email: 'founder@example.com' } })
  );

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/billing/checkout`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.url, 'https://checkout.stripe.com/pay/cs_test_123');
    assert.equal(body.sessionId, 'cs_test_123');

    // Verify the session was built with the right shape: subscription mode, the
    // signed-in user's email, and their id threaded through for the webhook to find.
    assert.equal(fakeStripe.calls.checkoutSessionsCreate.length, 1);
    const params = fakeStripe.calls.checkoutSessionsCreate[0];
    assert.equal(params.mode, 'subscription');
    assert.equal(params.customer_email, 'founder@example.com');
    assert.equal(params.client_reference_id, 'user_abc');
    assert.equal(params.line_items[0].price, 'price_fake');
  } finally {
    server.close();
  }
});

test('POST /billing/checkout uses an explicit priceId from the request body over the env default', async () => {
  const fakeStripe = createFakeStripeClient();
  setStripeClientForTesting(fakeStripe);
  setSupabaseAdminClientForTesting(createFakeSupabaseAdminClient());

  const { server, baseUrl } = await startTestServer();
  try {
    await fetch(`${baseUrl}/billing/checkout`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceId: 'price_custom_override' }),
    });

    const params = fakeStripe.calls.checkoutSessionsCreate[0];
    assert.equal(params.line_items[0].price, 'price_custom_override');
  } finally {
    server.close();
  }
});
