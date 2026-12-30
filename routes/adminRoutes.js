const express = require('express');
const { ObjectId } = require('mongodb');
const { getCollections } = require('../config/db');
const { verifyToken, verifyAdmin } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');

const router = express.Router();

// All admin routes require verifyToken + verifyAdmin
router.use(verifyToken, verifyAdmin);

// GET /api/admin/stats - Overview metrics + pending campaigns
router.get('/stats', async (req, res) => {
  try {
    const {
      usersCollection,
      campaignsCollection,
      paymentsCollection,
      withdrawalsCollection,
    } = await getCollections();

    const [users, pendingCampaigns, paymentsCount, approvedWithdrawalsCount] =
      await Promise.all([
        usersCollection.find({}, { projection: { password: 0 } }).toArray(),
        campaignsCollection
          .find({ status: 'pending' })
          .sort({ created_at: -1 })
          .toArray(),
        paymentsCollection.countDocuments({ status: 'succeeded' }),
        withdrawalsCollection.countDocuments({ status: 'approved' }),
      ]);

    const totalSupporters = users.filter((u) => u.role === 'Supporter').length;
    const totalCreators = users.filter((u) => u.role === 'Creator').length;
    const totalAvailableCredits = users.reduce((sum, u) => sum + Number(u.credits || 0), 0);
    const totalPaymentsProcessed = paymentsCount + approvedWithdrawalsCount;

    return res.json({
      totalSupporters,
      totalCreators,
      totalAvailableCredits,
      totalPaymentsProcessed,
      pendingCampaigns,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load admin statistics' });
  }
});

// PATCH /api/admin/campaigns/:id/approve
router.patch('/campaigns/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid campaign ID' });
    }

    const { campaignsCollection } = await getCollections();
    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    await campaignsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'approved' } }
    );

    await createNotification({
      message: `Your campaign "${campaign.campaign_title}" has been approved by Admin and is now live!`,
      toEmail: campaign.creator_email,
      actionRoute: '/dashboard/my-campaigns',
    });

    return res.json({ message: 'Campaign approved' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to approve campaign' });
  }
});

// PATCH /api/admin/campaigns/:id/reject
router.patch('/campaigns/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid campaign ID' });
    }

    const { campaignsCollection } = await getCollections();
    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    await campaignsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'rejected' } }
    );

    await createNotification({
      message: `Your campaign "${campaign.campaign_title}" was rejected by Admin.`,
      toEmail: campaign.creator_email,
      actionRoute: '/dashboard/my-campaigns',
    });

    return res.json({ message: 'Campaign rejected and creator notified' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to reject campaign' });
  }
});

// GET /api/admin/campaigns - All campaigns for Manage Campaigns
router.get('/campaigns', async (req, res) => {
  try {
    const { campaignsCollection } = await getCollections();
    const campaigns = await campaignsCollection
      .find({})
      .sort({ created_at: -1 })
      .toArray();
    return res.json(campaigns);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load campaigns' });
  }
});

// DELETE /api/admin/campaigns/:id - Admin deletes any campaign
router.delete('/campaigns/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid campaign ID' });
    }

    const { campaignsCollection, contributionsCollection } = await getCollections();
    const result = await campaignsCollection.deleteOne({ _id: new ObjectId(id) });
    if (result.deletedCount === 0) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    await contributionsCollection.deleteMany({ campaign_id: id });
    return res.json({ message: 'Campaign deleted by Admin' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to delete campaign' });
  }
});

// GET /api/admin/withdrawals - Pending withdrawal requests
router.get('/withdrawals', async (req, res) => {
  try {
    const { withdrawalsCollection } = await getCollections();
    const requests = await withdrawalsCollection
      .find({ status: 'pending' })
      .sort({ withdraw_date: -1 })
      .toArray();
    return res.json(requests);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load withdrawal requests' });
  }
});

// PATCH /api/admin/withdrawals/:id/approve - Payment Success button
router.patch('/withdrawals/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid withdrawal ID' });
    }

    const { withdrawalsCollection, usersCollection } = await getCollections();
    const withdrawal = await withdrawalsCollection.findOne({ _id: new ObjectId(id) });

    if (!withdrawal) {
      return res.status(404).json({ message: 'Withdrawal request not found' });
    }

    if (withdrawal.status !== 'pending') {
      return res.status(400).json({ message: 'Withdrawal request already processed' });
    }

    await Promise.all([
      withdrawalsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'approved', processed_at: new Date() } }
      ),
      usersCollection.updateOne(
        { user_email: withdrawal.creator_email },
        { $inc: { raised_credits: -Number(withdrawal.withdrawal_credit) } }
      ),
    ]);

    await createNotification({
      message: `Your withdrawal request of ${withdrawal.withdrawal_credit} credits ($${withdrawal.withdrawal_amount}) via ${withdrawal.payment_system} was approved!`,
      toEmail: withdrawal.creator_email,
      actionRoute: '/dashboard/withdrawals',
    });

    return res.json({ message: 'Withdrawal marked as paid and creator balance updated' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to approve withdrawal' });
  }
});

// GET /api/admin/users - All users
router.get('/users', async (req, res) => {
  try {
    const { usersCollection } = await getCollections();
    const users = await usersCollection
      .find({}, { projection: { password: 0 } })
      .sort({ created_at: -1 })
      .toArray();
    return res.json(users);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load users' });
  }
});

// PATCH /api/admin/users/:id/role - Update user role
router.patch('/users/:id/role', async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    if (!['Admin', 'Creator', 'Supporter'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role selected' });
    }

    const { usersCollection } = await getCollections();
    const result = await usersCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: { role } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.json({ message: `User role updated to ${role}` });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to update user role' });
  }
});

// DELETE /api/admin/users/:id - Remove user
router.delete('/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const { usersCollection } = await getCollections();
    const targetUser = await usersCollection.findOne({ _id: new ObjectId(id) });
    if (!targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (targetUser.user_email === req.user.user_email) {
      return res.status(400).json({ message: 'You cannot delete your own admin account' });
    }

    await usersCollection.deleteOne({ _id: new ObjectId(id) });
    return res.json({ message: 'User removed from platform' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to remove user' });
  }
});

module.exports = router;
