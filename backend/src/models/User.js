const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, default: '' },
  password: { type: String, default: '' },
  passwordHash: { type: String, default: '' },
  role: {
    type: String,
    default: 'user'
  },
  location: {
    address: { type: String, default: '' },
    latitude: { type: Number, default: 0 },
    longitude: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now },
    isEditedOnce: { type: Boolean, default: false }
  },
  homeAddress: { type: String, default: '' },
  emergencyContacts: [
    {
      id: String,
      name: String,
      phone: String,
      relation: String
    }
  ],
  createdAt: { type: Date, default: Date.now }
}, { strict: false });

module.exports = mongoose.model('User', userSchema);

