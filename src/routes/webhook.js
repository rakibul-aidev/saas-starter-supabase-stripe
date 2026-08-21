const { getStripeClient } = require('../lib/stripeClient');
const { getSupabaseAdminClient } = require('../lib/supabaseClient');

// Writes (or refreshes) the subscriptions row for a user from a real Stripe
// subscription object, so status/price/period always reflect what Stripe thinks is
// true rather than what we guessed from a lighter-weight event payload.
async function upsertSubscriptionFromStripeSubscription(admin, userId, stripeSubscription) {
  const { error } = await admin.from('subscriptions').upsert(
    {
      user_id: userId,
      stripe_customer_id: stripeSubscription.customer,
      stripe_subscription_id: stripeSubscription.id,
      status: stripeSubscription.status,
      price_id: stripeSubscription.items?.data?.[0]?.price?.id || null,
      current_period_end: stripeSubscription.current_period_end
        ? new Date(stripeSubscription.current_period_end * 1000).toISOString()
        : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'stripe_subscription_id' }
  );

  if (error) {
    console.error('webhook: failed to upsert subscription', error);
    throw error;
  }
}

// POST /billing/webhook — must be mounted with express.raw({ type: 'application/json' })
// (see server.js), NOT express.json(), because Stripe's signature check is computed
// over the exact raw request bytes. Parsing to JSON first and re-serializing would
// change the bytes and every signature check would fail.
async function handleStripeWebhook(req, res) {
  const stripe = getStripeClient();
  const signature = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (err) {
    console.error('webhook: signature verification failed', err.message);
    return res.status(400).json({ error: `Webhook signature verification failed: ${err.message}` });
  }

  const admin = getSupabaseAdminClient();

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.client_reference_id;

        if (!userId) {
          console.error('webhook: checkout.session.completed missing client_reference_id');
          break;
        }

        // The session only confirms checkout succeeded — fetch the actual
        // subscription object so we store its real status/price/period instead of
        // inferring them from the session payload.
        const subscription = await stripe.subscriptions.retrieve(session.subscription);
        await upsertSubscriptionFromStripeSubscription(admin, userId, subscription);
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        // These events carry Stripe ids, not our internal user id — look it up from
        // the row the checkout.session.completed handler created.
        const { data: existing, error } = await admin
          .from('subscriptions')
          .select('user_id')
          .eq('stripe_subscription_id', subscription.id)
          .maybeSingle();

        if (error || !existing) {
          console.error('webhook: no matching subscription row for', subscription.id, error);
          break;
        }

        await upsertSubscriptionFromStripeSubscription(admin, existing.user_id, subscription);
        break;
      }

      default:
        // Stripe expects a 200 for any event type this endpoint is subscribed to,
        // whether or not we act on it — falling through here is intentional.
        break;
    }

    res.json({ received: true });
  } catch (err) {
    console.error('webhook: handler error', err);
    res.status(500).json({ error: 'Webhook handler failed — see server logs' });
  }
}

module.exports = handleStripeWebhook;
