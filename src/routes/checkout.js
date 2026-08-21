const express = require('express');
const { getStripeClient } = require('../lib/stripeClient');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

// POST /billing/checkout — creates a Stripe Checkout Session for a subscription and
// hands the client back a URL to redirect the user to. Requires requireAuth so the
// session is tied to a real signed-in Supabase user, not an arbitrary email.
router.post('/checkout', requireAuth, async (req, res) => {
  const priceId = req.body?.priceId || process.env.STRIPE_PRICE_ID;
  if (!priceId) {
    return res.status(400).json({ error: 'No priceId provided and STRIPE_PRICE_ID is not set' });
  }

  try {
    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: req.user.email,
      // Ties the Checkout Session back to our internal Supabase user id, so the
      // webhook handler knows which user a subscription event belongs to — Stripe
      // has no concept of our user ids on its own.
      client_reference_id: req.user.id,
      success_url: process.env.CHECKOUT_SUCCESS_URL || 'http://localhost:3000/billing/success',
      cancel_url: process.env.CHECKOUT_CANCEL_URL || 'http://localhost:3000/billing/cancel',
    });

    res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error('checkout: failed to create session', err);
    res.status(500).json({ error: 'Could not start checkout — see server logs' });
  }
});

module.exports = router;
