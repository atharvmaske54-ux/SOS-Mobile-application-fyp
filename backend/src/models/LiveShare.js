const mongoose = require('mongoose');

const liveShareSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  shareToken: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  userName: { type: String },
  status: { type: String, enum: ['active', 'stopped', 'expired'], default: 'active' },
  durationMinutes: { type: Number, required: true },
  startedAt: { type: String, required: true },
  expiresAt: { type: String, required: true },
  stoppedAt: { type: String },
  expiredAt: { type: String },
  trackingUrl: { type: String },
  lastLocation: mongoose.Schema.Types.Mixed,
  locationHistory: [mongoose.Schema.Types.Mixed],
  createdAt: { type: Date, default: Date.now },
}, { strict: false });

module.exports = mongoose.model('LiveShare', liveShareSchema);

