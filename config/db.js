const { MongoClient, ServerApiVersion } = require('mongodb');

let client;
let dbInstance;

async function connectDB() {
  if (dbInstance) {
    return dbInstance;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables');
  }

  if (!client) {
    client = new MongoClient(uri, {
      serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
      },
    });
  }

  await client.connect();
  const dbName = process.env.DB_NAME || 'fundcraft_db';
  dbInstance = client.db(dbName);
  return dbInstance;
}

async function getCollections() {
  const db = await connectDB();
  return {
    db,
    usersCollection: db.collection('users'),
    campaignsCollection: db.collection('campaigns'),
    contributionsCollection: db.collection('contributions'),
    paymentsCollection: db.collection('payments'),
    withdrawalsCollection: db.collection('withdrawals'),
    notificationsCollection: db.collection('notifications'),
    reportsCollection: db.collection('reports'),
  };
}

module.exports = {
  connectDB,
  getCollections,
};
