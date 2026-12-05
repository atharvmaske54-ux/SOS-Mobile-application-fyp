const jwt = require('jsonwebtoken');
const dataStore = require('../store/dataStore');
const { requireEnv } = require('../config/env');

// No fallback value: a default secret in code would let anyone forge tokens.
const JWT_SECRET = requireEnv('JWT_SECRET');

// Every protected route needs "Authorization: Bearer <token>" from login/register.
// The user and role always come from the verified token, never from request headers.
const verifyAuth = (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, message: 'Please log in to continue.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = dataStore.find('users', u => u.id === decoded.id);
    // A token for a deleted account must not keep working.
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account not found. Please log in again.' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Session expired. Please log in again.' });
  }
};

module.exports = { verifyAuth, JWT_SECRET };
