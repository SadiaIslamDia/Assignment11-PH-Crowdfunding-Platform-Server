const express = require('express');
const { ObjectId } = require('mongodb');
const { getCollections } = require('../config/db');
const { verifyToken, verifyAdmin } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');

const router = express.Router();

// POST /api/reports - Any logged-in supporter/user can report a suspicious campaign
router.post('/', verifyToken, async (req, res) => {
  try {
    const { campaign_id, reason } = req.body;
    if (!campaign_id || !ObjectId.isValid(campaign_id) || !reason?.trim()) {
      return res.status(400).json({ message: 'Campaign ID and reason are required' });
    }

    const { campaignsCollection, reportsCollection } = await getCollections();
    const campaign = await campaignsCollection.findOne({ _id: new ObjectId(campaign_id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    const newReport = {
      campaign_id: campaign_id.toString(),
      campaign_title: campaign.campaign_title,
      creator_email: campaign.creator_email,
      reporter_name: req.user.display_name,
      reporter_email: req.user.user_email,
      reason: reason.trim(),
      date: new Date(),
      status: 'open',
    };

    const result = await reportsCollection.insertOne(newReport);
    return res.status(201).json({
      message: 'Campaign reported to platform administrators',
      report: { ...newReport, _id: result.insertedId },
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to submit report' });
  }
});

// GET /api/reports - Admin lists all campaign reports
router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { reportsCollection } = await getCollections();
    const reports = await reportsCollection.find({}).sort({ date: -1 }).toArray();
    return res.json(reports);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to fetch reports' });
  }
});

// PATCH /api/reports/:id/suspend - Admin suspends the reported campaign
router.patch('/:id/suspend', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid report ID' });
    }

    const { reportsCollection, campaignsCollection } = await getCollections();
    const report = await reportsCollection.findOne({ _id: new ObjectId(id) });
    if (!report) {
      return res.status(404).json({ message: 'Report not found' });
    }

    await Promise.all([
      campaignsCollection.updateOne(
        { _id: new ObjectId(report.campaign_id) },
        { $set: { status: 'suspended' } }
      ),
      reportsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'suspended' } }
      ),
    ]);

    if (report.creator_email) {
      await createNotification({
        message: `Your campaign "${report.campaign_title}" has been suspended following a moderation review.`,
        toEmail: report.creator_email,
        actionRoute: '/dashboard/my-campaigns',
      });
    }

    return res.json({ message: 'Reported campaign suspended' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to suspend campaign' });
  }
});

// DELETE /api/reports/:id/campaign - Admin deletes the reported campaign
router.delete('/:id/campaign', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid report ID' });
    }

    const { reportsCollection, campaignsCollection, contributionsCollection } =
      await getCollections();
    const report = await reportsCollection.findOne({ _id: new ObjectId(id) });
    if (!report) {
      return res.status(404).json({ message: 'Report not found' });
    }

    await Promise.all([
      campaignsCollection.deleteOne({ _id: new ObjectId(report.campaign_id) }),
      contributionsCollection.deleteMany({ campaign_id: report.campaign_id }),
      reportsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'deleted' } }
      ),
    ]);

    return res.json({ message: 'Reported campaign deleted' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to delete reported campaign' });
  }
});

module.exports = router;
