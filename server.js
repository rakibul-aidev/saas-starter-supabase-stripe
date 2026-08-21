require('dotenv').config();
const express = require('express');

const authRouter = require('./src/routes/auth');
const checkoutRouter = require('./src/routes/checkout');
const handleStripeWebhook = require('./src/routes/webhook');
const requireAuth = require('./src/middleware/requireAuth');
const requireActiveSubscription = require('./src/middleware/requireActiveSubscription');

const app = express();

// Stripe webhook signature verification needs the raw, unparsed request body, so this
// route is wired up BEFORE the global express.json() parser gets a chance to touch it.
app.post('/billing/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);

app.use(express.json());

app.use('/auth', authRouter);
app.use('/billing', checkoutRouter);

// Example paid-tier-gated route — replace with real product routes. Demonstrates the
// intended pattern: requireAuth first, then requireActiveSubscription.
app.get('/app/dashboard', requireAuth, requireActiveSubscription, (req, res) => {
  res.json({ message: `Welcome back, ${req.user.email}. Your subscription is active.` });
});

app.get('/health', (req, res) => res.json({ ok: true }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;

// Only auto-start the server when run directly (`node server.js` / `npm run dev`) —
// tests import `app` and manage their own listen()/close() on an ephemeral port.
if (require.main === module) {
  app.listen(PORT, () => console.log(`SaaS starter listening on port ${PORT}`));
}

module.exports = app;
