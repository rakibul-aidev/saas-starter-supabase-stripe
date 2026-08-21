const { createClient } = require('@supabase/supabase-js');

let cachedAdminClient = null;
let cachedPublicClient = null;

// Server-side client using the service-role key. This key bypasses Row Level Security,
// so it must NEVER be sent to the browser or committed to source control — it belongs
// in .env only, loaded server-side, exactly like the Stripe secret key.
//
// Client-side (browser) code should instead use SUPABASE_ANON_KEY, which respects RLS,
// so a signed-in user's requests are automatically scoped to their own rows.
//
// Cached (and injectable in tests, see setSupabaseAdminClientForTesting) for the same
// reason stripeClient.js caches its client: one real connection per process, and an
// easy seam to swap in a fake for tests that never touch a live Supabase project.
function getSupabaseAdminClient() {
  if (cachedAdminClient) return cachedAdminClient;

  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill in your project credentials.'
    );
  }

  cachedAdminClient = createClient(url, serviceRoleKey, {
    auth: {
      // This is a server-side client managing its own service-role session, not a
      // logged-in user's session — disable client-side session persistence.
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return cachedAdminClient;
}

// Allows tests to override the admin client with an in-memory fake instead of hitting
// a real Supabase project. Mirrors setStripeClientForTesting in stripeClient.js.
function setSupabaseAdminClientForTesting(fakeClient) {
  cachedAdminClient = fakeClient;
}

// Anon-key client with no user JWT attached — used for the public-facing auth flows
// (signup/login) that happen before a session exists. Respects RLS like any anon-key
// client, but auth.signUp/signInWithPassword don't need a user JWT to call.
function getSupabasePublicClient() {
  if (cachedPublicClient) return cachedPublicClient;

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY.');
  }

  cachedPublicClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return cachedPublicClient;
}

function setSupabasePublicClientForTesting(fakeClient) {
  cachedPublicClient = fakeClient;
}

// A client scoped to a specific end user's JWT, so Postgres RLS policies apply
// exactly as they would if the request came straight from the browser. Use this
// (not the admin client) whenever you're reading/writing data on a user's behalf.
function getSupabaseUserClient(userJwt) {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY.');
  }

  return createClient(url, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${userJwt}` },
    },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

module.exports = {
  getSupabaseAdminClient,
  setSupabaseAdminClientForTesting,
  getSupabasePublicClient,
  setSupabasePublicClientForTesting,
  getSupabaseUserClient,
};
