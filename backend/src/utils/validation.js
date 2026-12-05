// Server-side checks. The app validates too, but the server must never trust the client.
// The rules match mobile-app/src/utils/validation.ts so both sides give the same answer.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Indian mobile numbers: 10 digits starting 6–9, optionally prefixed by +91 / 91 / 0.
function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[\s()-]/g, '');
  const match = digits.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
}

function validateName(name) {
  const value = String(name || '').trim();
  if (value.length < 2) return 'Name must be at least 2 characters.';
  if (value.length > 60) return 'Name must be 60 characters or fewer.';
  return null;
}

function validateEmail(email) {
  return EMAIL_RE.test(String(email || '').trim()) ? null : 'Enter a valid email address.';
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Password must contain letters and numbers.';
  return null;
}

function validatePhone(phone) {
  return normalizePhone(phone) ? null : 'Enter a valid 10-digit Indian mobile number.';
}

// Returns the first error message, or null when every check passed.
function firstError(...errors) {
  return errors.find(Boolean) || null;
}

module.exports = { normalizePhone, validateName, validateEmail, validatePassword, validatePhone, firstError };
