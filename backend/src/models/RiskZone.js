const mongoose = require('mongoose');

const riskZoneSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    policeStation: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number], // [longitude, latitude] for GeoJSON
        required: true,
      },
    },
    radiusMeters: {
      type: Number,
      default: 500,
    },
    crimeData: {
      womenCrimes: { type: Number, default: 0 },
      theftRobbery: { type: Number, default: 0 },
      otherIpc: { type: Number, default: 0 },
    },
    crimeScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    surroundings: {
      poorLighting: { type: Number, default: 0 },
      noPolice1km: { type: Number, default: 0 },
      industrialIsolated: { type: Number, default: 0 },
      narrowLanes: { type: Number, default: 0 },
      fewShopsOpenLate: { type: Number, default: 0 },
    },
    surroundingsScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 50,
    },
    riskScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    riskLevel: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Low',
    },
    reasons: {
      type: [String],
      default: [],
    },
    source: {
      type: String,
      default: 'Mumbai Police & NCRB',
    },
    sourceYear: {
      type: Number,
      default: 2024,
    },
  },
  {
    timestamps: true,
    strict: false,
  }
);

// 2dsphere index for fast geospatial queries along routes and near user
riskZoneSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('RiskZone', riskZoneSchema);
