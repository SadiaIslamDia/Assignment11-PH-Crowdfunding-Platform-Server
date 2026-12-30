const bcrypt = require('bcryptjs');
const { getCollections } = require('../config/db');

async function seedAdmin() {
  try {
    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@fundcraft.com').toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@1234';
    const adminName = process.env.ADMIN_NAME || 'Platform Admin';

    const { usersCollection } = await getCollections();
    const existingAdmin = await usersCollection.findOne({ user_email: adminEmail });

    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash(adminPassword, 10);
      await usersCollection.insertOne({
        display_name: adminName,
        user_email: adminEmail,
        photo_url: 'https://i.ibb.co/4pDNDk1/avatar.png',
        password: hashedPassword,
        role: 'Admin',
        credits: 0,
        raised_credits: 0,
        created_at: new Date(),
      });
      console.log(`Seeded default Admin account: ${adminEmail}`);
    }
  } catch (error) {
    console.error('Admin seed check skipped or failed:', error.message);
  }
}

module.exports = seedAdmin;
