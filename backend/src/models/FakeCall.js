const mongoose = require('mongoose');

const fakeCallSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    sessionId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    caller: {
      id: String,
      name: String,
      category: String,
      subtitle: String,
      lineLabel: String,
      initials: String,
      avatarColor: String,
      audioScript: String,
    },
    delaySeconds: { type: Number, default: 0 },
    scheduledTime: { type: String },
    status: {
      type: String,
      enum: ['scheduled', 'triggered', 'cancelled'],
      default: 'scheduled',
    },
    isSimulated: { type: Boolean, default: true },
    createdAt: { type: String },
    cancelledAt: { type: String },
    action: { type: String },
  },
  { strict: false }
);

module.exports = mongoose.model('FakeCall', fakeCallSchema);
