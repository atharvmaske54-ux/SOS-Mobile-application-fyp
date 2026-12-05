const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
const mongoose = require('mongoose');
// Read from backend/.env; never hard-code the connection string.
const { requireEnv } = require('../src/config/env');
const uri = requireEnv('MONGO_URI');

async function run() {
  await mongoose.connect(uri);
  const regex = /^(testuser_|singleedit_)/;
  const res = await mongoose.connection.db.collection('users').deleteMany({ email: { $regex: regex } });
  console.log('Cleaned up test users from Atlas:', res.deletedCount);
  const remaining = await mongoose.connection.db.collection('users').countDocuments();
  console.log('Remaining users in Atlas:', remaining);
  process.exit(0);
}
run();
