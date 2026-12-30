const express = require('express');
const { ObjectId } = require('mongodb');
const { getCollections } = require('../config/db');
const { verifyToken, verifyCreator } = require('../middleware/auth');

const router = express.Router();

// GET /api/campaigns/top-funded - Top 6 approved campaigns by amount_raised
router.get('/top-funded', async (req, res) => {
  try {
    const { campaignsCollection } = await getCollections();
    const campaigns = await campaignsCollection
      .find({ status: 'approved' })
      .sort({ amount_raised: -1 })
      .limit(6)
      .toArray();

    return res.json(campaigns);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load top funded campaigns' });
  }
});

// GET /api/campaigns - Explore active approved campaigns with aggregation search & filter
router.get('/', async (req, res) => {
  try {
    const { search = '', category = '', sort = 'deadline_asc', minGoal, maxGoal } = req.query;
    const { campaignsCollection } = await getCollections();

    const todayStr = new Date().toISOString().split('T')[0];
    const matchStage = {
      status: 'approved',
      deadline: { $gte: todayStr },
    };

    if (category && category !== 'All') {
      matchStage.category = category;
    }

    if (search.trim()) {
      matchStage.$or = [
        { campaign_title: { $regex: search.trim(), $options: 'i' } },
        { campaign_story: { $regex: search.trim(), $options: 'i' } },
        { creator_name: { $regex: search.trim(), $options: 'i' } },
      ];
    }

    if (minGoal || maxGoal) {
      matchStage.funding_goal = {};
      if (minGoal) matchStage.funding_goal.$gte = Number(minGoal);
      if (maxGoal) matchStage.funding_goal.$lte = Number(maxGoal);
    }

    let sortStage = { deadline: 1 };
    if (sort === 'deadline_desc') sortStage = { deadline: -1 };
    else if (sort === 'raised_desc') sortStage = { amount_raised: -1 };
    else if (sort === 'goal_asc') sortStage = { funding_goal: 1 };
    else if (sort === 'goal_desc') sortStage = { funding_goal: -1 };

    const campaigns = await campaignsCollection
      .aggregate([{ $match: matchStage }, { $sort: sortStage }])
      .toArray();

    return res.json(campaigns);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load campaigns', error: error.message });
  }
});

// GET /api/campaigns/creator/my-campaigns - Creator's campaigns sorted descending by deadline
router.get('/creator/my-campaigns', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { campaignsCollection } = await getCollections();
    const campaigns = await campaignsCollection
      .find({ creator_email: req.user.user_email })
      .sort({ deadline: -1 })
      .toArray();

    return res.json(campaigns);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load your campaigns' });
  }
});

// GET /api/campaigns/:id - Single campaign details
router.get('/:id', async (req, res) => {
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

    return res.json(campaign);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to fetch campaign details' });
  }
});

// POST /api/campaigns - Creator adds a new campaign (saved with status: "pending")
router.post('/', verifyToken, verifyCreator, async (req, res) => {
  try {
    const {
      campaign_title,
      campaign_story,
      category,
      funding_goal,
      minimum_Contribution,
      deadline,
      reward_info,
      campaign_image_url,
    } = req.body;

    if (
      !campaign_title ||
      !campaign_story ||
      !category ||
      !funding_goal ||
      !minimum_Contribution ||
      !deadline ||
      !reward_info ||
      !campaign_image_url
    ) {
      return res.status(400).json({ message: 'All campaign fields are required' });
    }

    const { campaignsCollection } = await getCollections();
    const newCampaign = {
      campaign_title: campaign_title.trim(),
      campaign_story: campaign_story.trim(),
      category: category.trim(),
      funding_goal: Number(funding_goal),
      minimum_Contribution: Number(minimum_Contribution),
      amount_raised: 0,
      deadline,
      reward_info: reward_info.trim(),
      campaign_image_url: campaign_image_url.trim(),
      creator_name: req.user.display_name,
      creator_email: req.user.user_email,
      status: 'pending',
      created_at: new Date(),
    };

    const result = await campaignsCollection.insertOne(newCampaign);
    return res.status(201).json({
      message: 'Campaign submitted for admin approval',
      campaign: { ...newCampaign, _id: result.insertedId },
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to create campaign', error: error.message });
  }
});

// PATCH /api/campaigns/:id - Creator updates title, campaign_story, and reward_info
router.patch('/:id', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid campaign ID' });
    }

    const { campaign_title, campaign_story, reward_info } = req.body;
    const { campaignsCollection } = await getCollections();

    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    if (campaign.creator_email !== req.user.user_email) {
      return res.status(403).json({ message: 'You can only update your own campaigns' });
    }

    const updateFields = {};
    if (campaign_title) updateFields.campaign_title = campaign_title.trim();
    if (campaign_story) updateFields.campaign_story = campaign_story.trim();
    if (reward_info) updateFields.reward_info = reward_info.trim();

    await campaignsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateFields }
    );

    const updated = await campaignsCollection.findOne({ _id: new ObjectId(id) });
    return res.json({ message: 'Campaign updated successfully', campaign: updated });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to update campaign' });
  }
});

// DELETE /api/campaigns/:id - Creator deletes campaign & refunds approved Supporters
router.delete('/:id', verifyToken, verifyCreator, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid campaign ID' });
    }

    const { campaignsCollection, contributionsCollection, usersCollection } =
      await getCollections();

    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    if (campaign.creator_email !== req.user.user_email) {
      return res.status(403).json({ message: 'You can only delete your own campaigns' });
    }

    // Refund all approved (and pending) supporters who contributed credits to this campaign
    const refundableContributions = await contributionsCollection
      .find({
        campaign_id: id,
        status: { $in: ['approved', 'pending'] },
      })
      .toArray();

    for (const item of refundableContributions) {
      await usersCollection.updateOne(
        { user_email: item.Supporter_email },
        { $inc: { credits: Number(item.Contribution_amount) } }
      );
    }

    // If campaign had approved raised credits, deduct from creator's raised_credits
    const approvedSum = refundableContributions
      .filter((c) => c.status === 'approved')
      .reduce((acc, c) => acc + Number(c.Contribution_amount), 0);

    if (approvedSum > 0) {
      await usersCollection.updateOne(
        { user_email: campaign.creator_email },
        { $inc: { raised_credits: -approvedSum } }
      );
    }

    await contributionsCollection.deleteMany({ campaign_id: id });
    await campaignsCollection.deleteOne({ _id: new ObjectId(id) });

    return res.json({
      message: 'Campaign deleted and supporter contributions refunded',
      refundedCount: refundableContributions.length,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to delete campaign', error: error.message });
  }
});

module.exports = router;
