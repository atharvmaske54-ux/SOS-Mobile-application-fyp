const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    description: { type: String, required: true },
    location: { type: String, default: '' },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    dateTime: { type: String },
    isAnonymous: { type: Boolean, default: false },
    reporterId: { type: String, required: true, index: true },
    reporterName: { type: String },
    authorityEncryptedIdentity: { type: String },
    collegeId: { type: String },
    collegeName: { type: String },
    campusId: { type: String },
    campusName: { type: String },
    status: { type: String, default: 'Pending' },
    workflowStage: { type: String, default: 'Submitted' },
    assignedAuthority: { type: String },
    responseStatus: { type: String, default: 'Not Started' },
    media: mongoose.Schema.Types.Mixed,
    history: [mongoose.Schema.Types.Mixed],
    createdAt: { type: String },
  },
  { strict: false }
);

module.exports = mongoose.model('Incident', incidentSchema);
