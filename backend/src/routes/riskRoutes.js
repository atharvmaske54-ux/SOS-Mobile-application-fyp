const express = require('express');
const router = express.Router();
const riskController = require('../controllers/riskController');
const { verifyAuth } = require('../middleware/authMiddleware');

// Logged-in users only: chat will call a paid AI API and routing calls rate-limited public services.
router.use(verifyAuth);

router.get('/zones', riskController.getRiskZones);
router.post('/chat', riskController.chat);

module.exports = router;

