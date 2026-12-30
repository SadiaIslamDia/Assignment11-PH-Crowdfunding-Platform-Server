const express = require('express');
const { ObjectId } = require('mongodb');
const { getCollections } = require('../config/db');
const { verifyToken, verifySupporter, verifyCreator } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');

const router = express.Router();

// POST /api/contributions - Supporter submits a contribution (status: "pending")
router.post('/', verifyToken, verifySupporter, async (req, res) => {
  try {
    const { campaign_id, Contribution_amount, message } = req.body;
    const amount = Number(Contribution_amount);

    if (!campaign_id || !ObjectId.isValid(campaign_id) || !amount || amount <= 0) {
      return res.status(400).json({ message: 'Valid campaign ID and contribution amount are required' });
    }

    const { campaignsCollection, contributionsCollection, usersCollection } =
      await getCollections();

    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(campaign_id) });
    if (!campaign || campaign.status !== 'approved') {
      return res.status(404).json({ message: 'Approved campaign not found' });
    }

    if (amount < Number(campaign.minimum_Contribution)) {
      return res.status(400).json({
        message: `Minimum contribution for this campaign is ${campaign.minimum_Contribution} credits`,
      });
    }

    const supporter = await usersCollection.findOne({ user_email: req.user.user_email });
    if (!supporter || Number(supporter.credits) < amount) {
      return res.status(400).json({ message: 'Insufficient credits for this contribution' });
    }

    // Reserve/deduct credits immediately; refunded if creator rejects
    await usersCollection.updateOne(
      { user_email: supporter.user_email },
      { $inc: { credits: -amount } }
    );

    const newContribution = {
      campaign_id: campaign_id.toString(),
      campaign_title: campaign.campaign_title,
      Contribution_amount: amount,
      Supporter_email: supporter.user_email,
      Supporter_name: supporter.display_name,
      creator_name: campaign.creator_name,
      creator_email: campaign.creator_email,
      message: message?.trim() || '',
      current_date: new Date(),
      status: 'pending',
    };

    const result = await contributionsCollection.insertOne(newContribution);

    await createNotification({
      message: `${supporter.display_name} contributed ${amount} credits to "${campaign.campaign_title}"`,
      toEmail: campaign.creator_email,
      actionRoute: '/dashboard/creator-home',
    });

    return res.status(201).json({
      message: 'Contribution submitted and awaiting creator review',
      contribution: { ...newContribution, _id: result.insertedId },
      remainingCredits: Number(supporter.credits) - amount,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to submit contribution', error: error.message });
  }
});

// GET /api/contributions/supporter/stats - Supporter dashboard stats + approved contributions
router.get('/supporter/stats', verifyToken, verifySupporter, async (req, res) => {
  try {
    const { contributionsCollection } = await getCollections();
    const email = req.user.user_email;

    const allContributions = await contributionsCollection
      .find({ Supporter_email: email })
      .sort({ current_date: -1 })
      .toArray();

    const totalContributions = allContributions.length;
    const pendingContributions = allContributions.filter((c) => c.status === 'pending').length;
    const approvedContributionsList = allContributions.filter((c) => c.status === 'approved');
    const totalContributedAmount = approvedContributionsList.reduce(
      (sum, item) => sum + Number(item.Contribution_amount),
      0
    );

    return res.json({
      totalContributions,
      pendingContributions,
      totalContributedAmount,
      approvedContributions: approvedContributionsList,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load supporter stats' });
  }
});

// GET /api/contributions/supporter/my - Paginated contributions for Supporter
router.get('/supporter/my', verifyToken, verifySupporter, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 6);
    const skip = (page - 1) * limit;

    const { contributionsCollection } = await getCollections();
    const query = { Supporter_email: req.user.user_email };

    const [items, total] = await Promise.all([
      contributionsCollection
        .find(query)
        .sort({ current_date: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      contributionsCollection.countDocuments(query),
    ]);

    return res.json({
      items,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load contributions' });
  }
});

// GET /api/contributions/creator/overview - Creator stats + pending contributions to review
router.get('/creator/overview', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { campaignsCollection, contributionsCollection } = await getCollections();
    const email = req.user.user_email;
    const todayStr = new Date().toISOString().split('T')[0];

    const [campaigns, pendingContributions] = await Promise.all([
      campaignsCollection.find({ creator_email: email }).toArray(),
      contributionsCollection
        .find({ creator_email: email, status: 'pending' })
        .sort({ current_date: -1 })
        .toArray(),
    ]);

    const totalCampaigns = campaigns.length;
    const activeCampaigns = campaigns.filter(
      (c) => c.status === 'approved' && c.deadline >= todayStr
    ).length;
    const totalRaised = campaigns.reduce((sum, c) => sum + Number(c.amount_raised || 0), 0);

    return res.json({
      totalCampaigns,
      activeCampaigns,
      totalRaised,
      pendingContributions,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load creator overview' });
  }
});

// PATCH /api/contributions/:id/approve - Creator approves contribution
router.patch('/:id/approve', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid contribution ID' });
    }

    const { contributionsCollection, campaignsCollection, usersCollection } =
      await getCollections();

    const contribution = await contributionsCollection.findOne({ _id: new ObjectId(id) });
    if (!contribution) {
      return res.status(404).json({ message: 'Contribution not found' });
    }

    if (contribution.creator_email !== req.user.user_email) {
      return res.status(403).json({ message: 'Forbidden: not your campaign contribution' });
    }

    if (contribution.status !== 'pending') {
      return res.status(400).json({ message: 'Contribution has already been processed' });
    }

    const amount = Number(contribution.Contribution_amount);

    await Promise.all([
      contributionsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'approved' } }
      ),
      campaignsCollection.updateOne(
        { _id: new ObjectId(contribution.campaign_id) },
        { $inc: { amount_raised: amount } }
      ),
      usersCollection.updateOne(
        { user_email: contribution.creator_email },
        { $inc: { raised_credits: amount } }
      ),
    ]);

    await createNotification({
      message: `Your Contribution of ${amount} credits to ${contribution.campaign_title} was approved by ${contribution.creator_name}`,
      toEmail: contribution.Supporter_email,
      actionRoute: '/dashboard/supporter-home',
    });

    return res.json({ message: 'Contribution approved' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to approve contribution' });
  }
});

// PATCH /api/contributions/:id/reject - Creator rejects contribution & refunds Supporter
router.patch('/:id/reject', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid contribution ID' });
    }

    const { contributionsCollection, usersCollection } = await getCollections();

    const contribution = await contributionsCollection.findOne({ _id: new ObjectId(id) });
    if (!contribution) {
      return res.status(404).json({ message: 'Contribution not found' });
    }

    if (contribution.creator_email !== req.user.user_email) {
      return res.status(403).json({ message: 'Forbidden: not your campaign contribution' });
    }

    if (contribution.status !== 'pending') {
      return res.status(400).json({ message: 'Contribution has already been processed' });
    }

    const amount = Number(contribution.Contribution_amount);

    await Promise.all([
      contributionsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'rejected' } }
      ),
      usersCollection.updateOne(
        { user_email: contribution.Supporter_email },
        { $inc: { credits: amount } }
      ),
    ]);

    await createNotification({
      message: `Your Contribution of ${amount} credits to ${contribution.campaign_title} was rejected by ${contribution.creator_name}. Credits refunded.`,
      toEmail: contribution.Supporter_email,
      actionRoute: '/dashboard/my-contributions',
    });

    return res.json({ message: 'Contribution rejected and credits refunded to supporter' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to reject contribution' });
  }
});

module.exports = router;
