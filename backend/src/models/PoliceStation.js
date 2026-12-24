const mongoose = require('mongoose');

// Official Mumbai police stations, filled by scripts/importPoliceStations.js --write.
const policeStationSchema = new mongoose.Schema(
  {
    psId: { type: Number, required: true, unique: true }, // the "ps" number on mumbaipolice.gov.in
    name: { type: String, required: true },
    type: { type: String, enum: ['local', 'cyber', 'coastal'], default: 'local' },
    phones: [String],
    email: String,
    division: String,
    zone: String,
    region: String,
    riskRegion: String, // region name used by the risk scoring
    riskZoneId: String,
    nearestRailwayStation: String,
    location: {
      // No default here: a station without a known position must have no location at all.
      type: { type: String, enum: ['Point'] },
      coordinates: { type: [Number], default: undefined }, // [longitude, latitude]
    },
    locationSource: String,
    locationExact: Boolean,
    sourceUrl: String,
    importedAt: Date,
  },
  { collection: 'policeStations' }
);
policeStationSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('PoliceStation', policeStationSchema);
