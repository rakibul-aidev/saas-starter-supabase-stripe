const { getSupabaseAdminClient } = require('../lib/supabaseClient');

// Verifies the Supabase JWT sent in the Authorization header (Bearer <token>) and
// attaches the resolved user to req.user. Every protected route should sit behind
// this middleware — it's the server-side check, not just a hidden frontend route.
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : null;

  if (!token) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.user = data.user;
    req.userJwt = token;
    next();
  } catch (err) {
    // Distinguish "we couldn't reach Supabase / misconfiguration" from "bad token",
    // so a config mistake doesn't look like every user is unauthorized.
    console.error('requireAuth: failed to verify session', err);
    res.status(500).json({ error: 'Auth check failed — see server logs' });
  }
}

module.exports = requireAuth;
