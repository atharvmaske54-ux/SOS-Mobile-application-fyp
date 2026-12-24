const express = require('express');
const router = express.Router();
const mapController = require('../controllers/mapController');
const { verifyAuth } = require('../middleware/authMiddleware');

// Logged-in users only: these proxy rate-limited public services (OSRM, Nominatim).
router.use(verifyAuth);

router.get('/search', mapController.searchDestination);
router.get('/nearby', mapController.findNearbyEmergencyServices);
router.get('/safe-spots', mapController.getSafeSpots);
router.get('/police-stations', mapController.getPoliceStations);
router.post('/safe-route', mapController.calculateSafeRoute);

module.exports = router;
