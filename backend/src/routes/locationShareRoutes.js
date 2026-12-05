const express = require('express');
const router = express.Router();
const locationShareController = require('../controllers/locationShareController');
const { verifyAuth } = require('../middleware/authMiddleware');

router.post('/start', verifyAuth, locationShareController.startSession);
router.post('/update', verifyAuth, locationShareController.updateLocation);
router.post('/stop', verifyAuth, locationShareController.stopSession);
router.get('/active', verifyAuth, locationShareController.getActiveSession);

// Public read endpoint for shared tracking links (invalidated automatically when stopped/expired)
router.get('/track/:token', locationShareController.getPublicTracking);

module.exports = router;

