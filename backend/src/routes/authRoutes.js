const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { verifyAuth } = require('../middleware/authMiddleware');

router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/google', authController.googleLogin);

router.get('/profile', verifyAuth, authController.getProfile);
router.get('/me', verifyAuth, authController.getProfile);
router.put('/profile', verifyAuth, authController.updateProfile);

router.get('/contacts', verifyAuth, authController.getEmergencyContacts);
router.post('/contacts', verifyAuth, authController.addEmergencyContact);
router.put('/contacts/:id', verifyAuth, authController.updateEmergencyContact);
router.patch('/contacts/:id/primary', verifyAuth, authController.setPrimaryContact);
router.delete('/contacts/:id', verifyAuth, authController.removeEmergencyContact);

module.exports = router;
