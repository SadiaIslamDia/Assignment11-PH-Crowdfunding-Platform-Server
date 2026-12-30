const { getCollections } = require('../config/db');

/**
 * Inserts a notification document into the notifications collection.
 * Format matches the platform specification:
 * { message, toEmail, actionRoute, time, read }
 */
async function createNotification({ message, toEmail, actionRoute }) {
  if (!message || !toEmail) return null;

  const { notificationsCollection } = await getCollections();
  const doc = {
    message,
    toEmail: toEmail.toLowerCase(),
    actionRoute: actionRoute || '/dashboard',
    time: new Date(),
    read: false,
  };

  await notificationsCollection.insertOne(doc);
  return doc;
}

module.exports = {
  createNotification,
};
