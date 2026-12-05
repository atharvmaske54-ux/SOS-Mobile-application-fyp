const mongoose = require('mongoose');

// A trusted emergency contact. Each user has at most one primary contact.
const contactSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  phone: { type: String, required: true },
  relation: { type: String, default: '' },
  isPrimary: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Contact', contactSchema);
