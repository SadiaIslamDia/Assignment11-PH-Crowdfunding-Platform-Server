const express = require('express');
const { getCollections } = require('../config/db');
const { verifyToken, verifyCreator } = require('../middleware/auth');

const router = express.Router();

// GET /api/withdrawals/creator - Creator earnings summary + withdrawal history
router.get('/creator', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { withdrawalsCollection, usersCollection } = await getCollections();
    const email = req.user.user_email;

    const [creator, withdrawals] = await Promise.all([
      usersCollection.findOne({ user_email: email }),
      withdrawalsCollection
        .find({ creator_email: email })
        .sort({ withdraw_date: -1 })
        .toArray(),
    ]);

    const raisedCredits = Number(creator?.raised_credits || 0);
    const withdrawableDollars = Number((raisedCredits / 20).toFixed(2));

    return res.json({
      raisedCredits,
      withdrawableDollars,
      withdrawals,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load withdrawal data' });
  }
});

// POST /api/withdrawals - Creator submits withdrawal request
// Business rule: 20 Credits = 1 Dollar, minimum 200 credits ($10)
router.post('/', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { withdrawal_credit, payment_system, account_number } = req.body;
    const creditsToWithdraw = Number(withdrawal_credit);

    if (!creditsToWithdraw || creditsToWithdraw < 200) {
      return res.status(400).json({
        message: 'Minimum withdrawal is 200 credits ($10)',
      });
    }

    if (!payment_system || !account_number?.trim()) {
      return res.status(400).json({
        message: 'Payment system and account number are required',
      });
    }

    const { withdrawalsCollection, usersCollection } = await getCollections();
    const creator = await usersCollection.findOne({ user_email: req.user.user_email });
    const availableRaised = Number(creator?.raised_credits || 0);

    if (availableRaised < 200 || creditsToWithdraw > availableRaised) {
      return res.status(400).json({ message: 'Insufficient credit' });
    }

    const withdrawalAmount = Number((creditsToWithdraw / 20).toFixed(2));

    const newWithdrawal = {
      creator_email: creator.user_email,
      creator_name: creator.display_name,
      withdrawal_credit: creditsToWithdraw,
      withdrawal_amount: withdrawalAmount,
      payment_system,
      account_number: account_number.trim(),
      withdraw_date: new Date(),
      status: 'pending',
    };

    const result = await withdrawalsCollection.insertOne(newWithdrawal);
    return res.status(201).json({
      message: 'Withdrawal request submitted for admin approval',
      withdrawal: { ...newWithdrawal, _id: result.insertedId },
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to submit withdrawal request' });
  }
});

module.exports = router;
