const Stripe = require('stripe');

let cachedClient = null;

// Injectable factory so tests can pass a fake Stripe-shaped client instead of
// hitting the real Stripe API (see tests/fake_stripe.js).
function getStripeClient() {
  if (cachedClient) return cachedClient;

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error('Missing STRIPE_SECRET_KEY. Copy .env.example to .env and fill in your Stripe secret key.');
  }

  cachedClient = new Stripe(secretKey, {
    apiVersion: '2024-06-20',
  });
  return cachedClient;
}

// Allows tests (or a future swap to a different provider) to override the client.
function setStripeClientForTesting(fakeClient) {
  cachedClient = fakeClient;
}

module.exports = { getStripeClient, setStripeClientForTesting };
