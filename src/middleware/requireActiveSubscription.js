const { getSupabaseAdminClient } = require('../lib/supabaseClient');

// Must run after requireAuth (needs req.user). Blocks the request unless this user
// has a subscription row with status 'active' or 'trialing' — the actual gate that
// makes "pay to unlock" real, enforced server-side rather than trusted from the client.
async function requireActiveSubscription(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'requireActiveSubscription must run after requireAuth' });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('subscriptions')
      .select('status')
      .eq('user_id', req.user.id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('requireActiveSubscription: query failed', error);
      return res.status(500).json({ error: 'Subscription check failed — see server logs' });
    }

    const activeStatuses = ['active', 'trialing'];
    if (!data || !activeStatuses.includes(data.status)) {
      return res.status(402).json({
        error: 'An active subscription is required for this feature.',
        checkoutUrl: '/billing/checkout',
      });
    }

    next();
  } catch (err) {
    console.error('requireActiveSubscription: unexpected error', err);
    res.status(500).json({ error: 'Subscription check failed — see server logs' });
  }
}

module.exports = requireActiveSubscription;
