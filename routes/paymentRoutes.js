const express = require('express');
const Stripe = require('stripe');
const { getCollections } = require('../config/db');
const { verifyToken, verifySupporter } = require('../middleware/auth');

const router = express.Router();

const CREDIT_PACKAGES = [
  { id: 'pack_100', credits: 100, price: 10 },
  { id: 'pack_300', credits: 300, price: 25 },
  { id: 'pack_800', credits: 800, price: 60 },
  { id: 'pack_1500', credits: 1500, price: 110 },
];

// GET /api/payments/packages
router.get('/packages', (req, res) => {
  return res.json(CREDIT_PACKAGES);
});

// POST /api/payments/create-payment-intent
router.post('/create-payment-intent', verifyToken, verifySupporter, async (req, res) => {
  try {
    const { packageId } = req.body;
    const selected = CREDIT_PACKAGES.find((p) => p.id === packageId);
    if (!selected) {
      return res.status(400).json({ message: 'Invalid credit package selected' });
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeKey || stripeKey.includes('your_stripe_secret_key')) {
      // Graceful demo fallback when Stripe key is not configured
      return res.json({
        clientSecret: `demo_secret_${Date.now()}`,
        demoMode: true,
        package: selected,
      });
    }

    const stripe = new Stripe(stripeKey);
    const paymentIntent = await stripe.paymentIntents.create({
      amount: selected.price * 100,
      currency: 'usd',
      payment_method_types: ['card'],
      metadata: {
        userEmail: req.user.user_email,
        credits: String(selected.credits),
      },
    });

    return res.json({
      clientSecret: paymentIntent.client_secret,
      demoMode: false,
      package: selected,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to initialize payment', error: error.message });
  }
});

// POST /api/payments/confirm - Save payment info and increase Supporter's credits
router.post('/confirm', verifyToken, verifySupporter, async (req, res) => {
  try {
    const { packageId, transactionId } = req.body;
    const selected = CREDIT_PACKAGES.find((p) => p.id === packageId);
    if (!selected) {
      return res.status(400).json({ message: 'Invalid credit package' });
    }

    const { paymentsCollection, usersCollection } = await getCollections();
    const paymentRecord = {
      user_email: req.user.user_email,
      user_name: req.user.display_name,
      package_id: selected.id,
      credits_purchased: selected.credits,
      amount_paid: selected.price,
      transaction_id: transactionId || `TXN_${Date.now()}`,
      payment_method: 'Stripe',
      status: 'succeeded',
      payment_date: new Date(),
    };

    await Promise.all([
      paymentsCollection.insertOne(paymentRecord),
      usersCollection.updateOne(
        { user_email: req.user.user_email },
        { $inc: { credits: selected.credits } }
      ),
    ]);

    const updatedUser = await usersCollection.findOne(
      { user_email: req.user.user_email },
      { projection: { password: 0 } }
    );

    return res.status(201).json({
      message: `Successfully purchased ${selected.credits} credits`,
      payment: paymentRecord,
      credits: updatedUser.credits,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to confirm payment', error: error.message });
  }
});

// GET /api/payments/history - Supporter payment history
router.get('/history', verifyToken, verifySupporter, async (req, res) => {
  try {
    const { paymentsCollection } = await getCollections();
    const payments = await paymentsCollection
      .find({ user_email: req.user.user_email })
      .sort({ payment_date: -1 })
      .toArray();

    return res.json(payments);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to fetch payment history' });
  }
});

module.exports = router;
