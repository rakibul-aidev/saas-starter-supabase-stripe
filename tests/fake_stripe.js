// In-memory fake of the Stripe Node SDK surface this app actually uses, so tests can
// exercise real route/webhook logic without a network call or a live Stripe account.
// Swapped in via setStripeClientForTesting (src/lib/stripeClient.js).

function createFakeStripeClient({ checkoutSession, subscription, webhookEvent, verifySignature } = {}) {
  const calls = {
    checkoutSessionsCreate: [],
    subscriptionsRetrieve: [],
    webhooksConstructEvent: [],
  };

  return {
    calls,

    checkout: {
      sessions: {
        create: async (params) => {
          calls.checkoutSessionsCreate.push(params);
          return (
            checkoutSession || {
              id: 'cs_test_fake',
              url: 'https://checkout.stripe.com/fake-session',
            }
          );
        },
      },
    },

    subscriptions: {
      retrieve: async (id) => {
        calls.subscriptionsRetrieve.push(id);
        return (
          subscription || {
            id,
            customer: 'cus_fake',
            status: 'active',
            items: { data: [{ price: { id: 'price_fake' } }] },
            current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
          }
        );
      },
    },

    webhooks: {
      // Real Stripe verifies an HMAC signature over the raw body. The fake instead
      // lets the test decide pass/fail via `verifySignature`, so signature-failure
      // behavior is still exercised without reimplementing Stripe's signing scheme.
      constructEvent: (rawBody, signatureHeader, secret) => {
        calls.webhooksConstructEvent.push({ rawBody, signatureHeader, secret });

        if (verifySignature && !verifySignature(signatureHeader)) {
          const err = new Error('No signatures found matching the expected signature for payload');
          throw err;
        }

        if (webhookEvent) return webhookEvent;

        // Default: parse the raw body as the event itself, mirroring how a real
        // Stripe test fixture is usually just the JSON payload you signed.
        return JSON.parse(rawBody.toString('utf8'));
      },
    },
  };
}

module.exports = { createFakeStripeClient };
