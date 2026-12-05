const mongoose = require('mongoose');

const sosSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String },
    userPhone: { type: String },
    mode: { type: String, enum: ['instant', 'silent', 'voice', 'timer_expired'], default: 'instant' },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    locationAddress: { type: String },
    status: {
      type: String,
      enum: ['active', 'resolved', 'cancelled', 'ACTIVE', 'DISPATCHED', 'RESOLVED', 'CANCELLED'],
      default: 'active',
    },
    contactsNotified: [mongoose.Schema.Types.Mixed],
    trackingUrl: { type: String },
    triggeredAt: { type: String },
    locationHistory: [mongoose.Schema.Types.Mixed],
    createdAt: { type: Date, default: Date.now },
  },
  { strict: false }
);

module.exports = mongoose.model('SOS', sosSchema);
