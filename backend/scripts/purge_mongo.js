const dns = require('dns');
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
} catch (e) {}

const mongoose = require('mongoose');
// Read from backend/.env; never hard-code the connection string.
const { requireEnv } = require('../src/config/env');
const uri = requireEnv('MONGO_URI');

async function purge() {
  console.log('Connecting to MongoDB Atlas...');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('✅ Connected to MongoDB Atlas');

  // 1. Drop incidents collection completely
  const collections = await mongoose.connection.db.listCollections({ name: 'incidents' }).toArray();
  if (collections.length > 0) {
    await mongoose.connection.db.dropCollection('incidents');
    console.log('✅ Dropped `incidents` collection completely from MongoDB Atlas');
  } else {
    console.log('ℹ️ `incidents` collection does not exist or already dropped');
  }

  // 2. Remove dummy users
  const dummyIds = ['usr-student-001', 'usr-auth-001', 'usr-patrol-001', 'usr-admin-001'];
  const userRes = await mongoose.connection.db.collection('users').deleteMany({
    id: { $in: dummyIds }
  });
  console.log('✅ Purged dummy mock users from MongoDB Atlas:', userRes.deletedCount);

  // 3. Clear dummy companions
  const compRes = await mongoose.connection.db.collection('companions').deleteMany({});
  console.log('✅ Purged dummy companion journeys from MongoDB Atlas:', compRes.deletedCount);

  // 4. Clear dummy SOS
  const sosRes = await mongoose.connection.db.collection('sos').deleteMany({});
  console.log('✅ Purged dummy SOS sessions from MongoDB Atlas:', sosRes.deletedCount);

  // 5. Clear dummy alerts
  const alertRes = await mongoose.connection.db.collection('alerts').deleteMany({});
  console.log('✅ Purged dummy alerts from MongoDB Atlas:', alertRes.deletedCount);

  // Check remaining collections
  const remaining = await mongoose.connection.db.listCollections().toArray();
  console.log('\n--- CURRENT MONGODB ATLAS STATUS ---');
  for (const c of remaining) {
    const count = await mongoose.connection.db.collection(c.name).countDocuments();
    console.log(` • Collection: ${c.name} (${count} documents)`);
  }

  await mongoose.disconnect();
  console.log('\n✅ Database clean up completed successfully!');
  process.exit(0);
}

purge().catch(err => {
  console.error('Purge error:', err);
  process.exit(1);
});
