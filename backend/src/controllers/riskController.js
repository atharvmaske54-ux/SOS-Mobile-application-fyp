const { getScoredZones, levelInfo } = require('../services/zoneService');
const { generateSafetyChatReply } = require('../services/geminiService');
const { distanceMeters } = require('../services/safeRouting');

// GET /risk/zones – every risk zone with its score for the current time of day.
const getRiskZones = async (req, res) => {
  try {
    const zones = await getScoredZones(new Date());
    res.json({ success: true, count: zones.length, levels: levelInfo(zones), zones });
  } catch (err) {
    console.error('[RiskController.getRiskZones]', err.message);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Could not load risk zones.' });
  }
};

const chat = async (req, res) => {
  try {
    const { message, latitude, longitude } = req.body || {};
    const cleanMessage = String(message || '').trim();
    if (!cleanMessage) {
      return res.status(400).json({ success: false, message: 'Please enter a message for the safety assistant.' });
    }
    if (cleanMessage.length > 1000) {
      return res.status(400).json({ success: false, message: 'Message must be 1000 characters or fewer.' });
    }

    let nearbyZoneSummary = '';
    const latNum = Number(latitude);
    const lngNum = Number(longitude);
    if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
      try {
        const zones = await getScoredZones(new Date());
        const nearby = zones
          .map(z => ({ ...z, dist: Math.round(distanceMeters({ latitude: latNum, longitude: lngNum }, z.center)) }))
          .filter(z => z.dist <= 1500)
          .sort((a, b) => a.dist - b.dist)
          .slice(0, 3);
        if (nearby.length > 0) {
          nearbyZoneSummary = nearby
            .map(z => `${z.name} (${z.riskLevel} risk, score ${z.riskScore}/100, ~${z.dist}m away${z.isSample ? ', sample data' : ''})`)
            .join('; ');
        }
      } catch {
        // Offline DB should not block the safety chat assistant.
      }
    }

    const result = await generateSafetyChatReply({
      message: cleanMessage,
      latitude: Number.isFinite(latNum) ? latNum : undefined,
      longitude: Number.isFinite(lngNum) ? lngNum : undefined,
      nearbyZoneSummary,
    });

    res.json(result);
  } catch (err) {
    console.error('[RiskController.chat] Error:', err);
    res.status(500).json({ success: false, message: 'Failed to process AI chat query' });
  }
};

module.exports = { getRiskZones, chat };
