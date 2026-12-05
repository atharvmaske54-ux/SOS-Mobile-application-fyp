const mongoose = require('mongoose');

const companionSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  userName: { type: String },
  startLocationName: { type: String },
  destinationName: { type: String },
  destination: { type: String },
  durationMinutes: { type: Number, default: 30 },
  startTime: { type: String },
  expectedEndTime: { type: String },
  status: {
    type: String,
    enum: ['active', 'completed', 'sos_triggered', 'ACTIVE', 'CHECKED_IN', 'COMPLETED', 'EXPIRED', 'ALARM'],
    default: 'active',
  },
  liveShareUrl: { type: String },
  shareWithContacts: { type: Boolean, default: false },
  lastCheckIn: { type: String },
  completedAt: { type: String },
  expiredAt: { type: String },
  startCoordinates: mongoose.Schema.Types.Mixed,
  lastLocation: mongoose.Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now },
}, { strict: false });

module.exports = mongoose.model('Companion', companionSchema);
