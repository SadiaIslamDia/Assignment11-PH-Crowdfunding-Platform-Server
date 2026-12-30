const express = require('express');
const { getCollections } = require('../config/db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

// GET /api/notifications - Notifications for logged-in user sorted descending by time
router.get('/', verifyToken, async (req, res) => {
  try {
    const { notificationsCollection } = await getCollections();
    const notifications = await notificationsCollection
      .find({ toEmail: req.user.user_email })
      .sort({ time: -1 })
      .limit(30)
      .toArray();

    return res.json(notifications);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load notifications' });
  }
});

// PATCH /api/notifications/mark-read - Mark all user notifications as read
router.patch('/mark-read', verifyToken, async (req, res) => {
  try {
    const { notificationsCollection } = await getCollections();
    await notificationsCollection.updateMany(
      { toEmail: req.user.user_email, read: false },
      { $set: { read: true } }
    );
    return res.json({ message: 'Notifications marked as read' });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to update notifications' });
  }
});

module.exports = router;
