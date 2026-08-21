const express = require('express');
const { getSupabasePublicClient, getSupabaseAdminClient } = require('../lib/supabaseClient');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

// POST /auth/signup — creates a Supabase Auth user, then mirrors it into
// public.profiles via the service-role client (the profiles RLS policy only lets a
// user select/update their own row, not insert it, so this has to happen server-side).
router.post('/signup', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  try {
    const supabase = getSupabasePublicClient();
    const { data, error } = await supabase.auth.signUp({ email, password });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    if (data.user) {
      const admin = getSupabaseAdminClient();
      const { error: profileError } = await admin
        .from('profiles')
        .upsert({ id: data.user.id, email: data.user.email }, { onConflict: 'id' });

      if (profileError) {
        // Don't fail the whole signup over a profile-mirror error — the auth user
        // was created successfully. Log it so it's visible in ops, not silent.
        console.error('signup: failed to create profile row', profileError);
      }
    }

    res.status(201).json({
      user: data.user,
      // null here if the Supabase project has "Confirm email" turned on — the caller
      // needs to tell the user to check their inbox before a session exists.
      session: data.session,
    });
  } catch (err) {
    console.error('signup: unexpected error', err);
    res.status(500).json({ error: 'Signup failed — see server logs' });
  }
});

// POST /auth/login — exchanges email/password for a Supabase session (access +
// refresh JWTs). The access token is what clients send as `Authorization: Bearer …`
// to every route behind requireAuth.
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  try {
    const supabase = getSupabasePublicClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      return res.status(401).json({ error: error.message });
    }

    res.json({ user: data.user, session: data.session });
  } catch (err) {
    console.error('login: unexpected error', err);
    res.status(500).json({ error: 'Login failed — see server logs' });
  }
});

// POST /auth/logout — best-effort server-side revocation of the refresh token so the
// session can't be silently renewed. Requires a supabase-js version that exposes
// auth.admin.signOut; if it's missing, this degrades to "the client should discard
// its token," which is noted in docs/HANDOVER.md.
router.post('/logout', requireAuth, async (req, res) => {
  try {
    const admin = getSupabaseAdminClient();
    if (admin.auth?.admin?.signOut) {
      await admin.auth.admin.signOut(req.userJwt, 'global');
    }
    res.json({ message: 'Logged out' });
  } catch (err) {
    console.error('logout: unexpected error', err);
    res.status(500).json({ error: 'Logout failed — see server logs' });
  }
});

module.exports = router;
