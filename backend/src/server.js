const express = require('express');
const cors = require('cors');
const path = require('path');
require('./config/env');
const { connectDB, getMongoStatus } = require('./config/db');
const dataStore = require('./store/dataStore');

const authRoutes = require('./routes/authRoutes');
const sosRoutes = require('./routes/sosRoutes');
const fakeCallRoutes = require('./routes/fakeCallRoutes');
const companionRoutes = require('./routes/companionRoutes');
const mapRoutes = require('./routes/mapRoutes');
const riskRoutes = require('./routes/riskRoutes');
const alertRoutes = require('./routes/alertRoutes');
const adminRoutes = require('./routes/adminRoutes');
const incidentRoutes = require('./routes/incidentRoutes');
const locationShareRoutes = require('./routes/locationShareRoutes');
const locationShareController = require('./controllers/locationShareController');

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for frontend and mobile apps
app.use(cors());

// Parse JSON and urlencoded body payloads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static file hosting for evidence uploads (photos, videos, audio)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Core API Route Integration
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/sos', sosRoutes);
app.use('/api/v1/fake-call', fakeCallRoutes);
app.use('/api/v1/fake-calls', fakeCallRoutes);
app.use('/api/v1/companion', companionRoutes);
app.use('/api/v1/map', mapRoutes);
app.use('/api/v1/risk', riskRoutes);
app.use('/api/v1/alerts', alertRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/incidents', incidentRoutes);
app.use('/api/v1/live-share', locationShareRoutes);

// Public live-location tracking page for shared links
app.get('/track/:token', locationShareController.renderTrackingPage);

// System Health Check
app.get('/api/v1/health', (req, res) => {
  const mongo = getMongoStatus();
  res.status(200).json({
    success: true,
    status: 'ok',
    db: mongo.connected ? 'connected' : 'disconnected',
    databaseName: mongo.databaseName,
    storageMode: mongo.connected ? 'mongodb' : 'json_fallback',
    storageLabel: mongo.connected ? 'MongoDB Atlas' : 'Local JSON Fallback (db_store.json)',
    ...(mongo.connected ? {} : { dbReason: mongo.reason }),
    timestamp: new Date().toISOString(),
  });
});

app.get('/health', (req, res) => {
  const mongo = getMongoStatus();
  res.status(200).json({
    success: true,
    status: 'ok',
    db: mongo.connected ? 'connected' : 'disconnected',
    databaseName: mongo.databaseName,
    storageMode: mongo.connected ? 'mongodb' : 'json_fallback',
    storageLabel: mongo.connected ? 'MongoDB Atlas' : 'Local JSON Fallback (db_store.json)',
    ...(mongo.connected ? {} : { dbReason: mongo.reason }),
    system: 'GuardianX Personal Safety API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Centralized Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('[SafeRoute API Error]:', err.stack || err.message || err);
  res.status(err.status || 500).json({
    success: false,
    error: err.name || 'InternalServerError',
    message: err.message || 'An unexpected error occurred on the safety system server.'
  });
});

// 404 Route Fallback
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'NotFound',
    message: `API endpoint '${req.originalUrl}' does not exist.`
  });
});

// Start MongoDB Atlas sync first (if MONGO_URI is set) so persisted records are ready before requests arrive.
async function startServer() {
  await connectDB();
  await dataStore.syncFromMongo();
  return app.listen(PORT, '0.0.0.0', () => {
    console.log(`[GuardianX Enterprise Backend] Running on http://0.0.0.0:${PORT}`);
    console.log(`[GuardianX API Docs] Base URL: http://localhost:${PORT}/api/v1`);
  });
}

if (require.main === module) {
  void startServer();
}

module.exports = app;
module.exports.startServer = startServer;

