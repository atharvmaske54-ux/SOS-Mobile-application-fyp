const dns = require('dns');
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
} catch (e) {}

const mongoose = require('mongoose');
require('./env');

// Read only from .env. Without it the server keeps running on the local db_store.json fallback.
const MONGO_URI = process.env.MONGO_URI;

let isConnected = false;
let lastConnectionError = null;

const connectDB = async () => {
  const uri = process.env.MONGO_URI || MONGO_URI;
  if (!uri || /YOUR_NEW_PASSWORD|NEW_PASSWORD|<.*>/i.test(uri)) {
    isConnected = false;
    lastConnectionError = uri
      ? 'MONGO_URI in backend/.env still contains a placeholder password.'
      : 'MONGO_URI is not set in backend/.env.';
    console.warn(`[MongoDB Notice]: ${lastConnectionError}`);
    console.log('[DataStore Fallback]: Operating local persistent store db_store.json.');
    return null;
  }
  if (isConnected && mongoose.connection.readyState === 1) {
    lastConnectionError = null;
    return mongoose.connection;
  }
  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
    });
    isConnected = true;
    lastConnectionError = null;
    console.log(`[MongoDB Atlas Connected ✅]: Host = ${conn.connection.host}, Database = ${conn.connection.name}`);
    return conn;
  } catch (error) {
    isConnected = false;
    lastConnectionError = error.message;
    console.warn(`[MongoDB Atlas Notice]: ${error.message}`);
    console.log('[DataStore Fallback]: Operating local persistent store db_store.json.');
    return null;
  }
};

const isMongoDBConnected = () => isConnected && mongoose.connection.readyState === 1;

const getMongoStatus = () => ({
  connected: isMongoDBConnected(),
  readyState: mongoose.connection.readyState,
  databaseName: isMongoDBConnected() ? mongoose.connection.name : null,
  reason: isMongoDBConnected() ? null : lastConnectionError || 'MongoDB disconnected.',
});

module.exports = {
  connectDB,
  isMongoDBConnected,
  getMongoStatus,
};
