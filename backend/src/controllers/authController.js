const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const dataStore = require('../store/dataStore');
const { JWT_SECRET } = require('../middleware/authMiddleware');
const { ROLE_PERMISSIONS } = require('../middleware/rbacMiddleware');
const {
  normalizePhone,
  validateName,
  validateEmail,
  validatePassword,
  validatePhone,
  firstError,
} = require('../utils/validation');

const MAX_CONTACTS = 10;

// Primary contact first, then oldest first, so SOS messages always list them in the same order.
const contactsOf = userId =>
  dataStore
    .filter('contacts', c => c.userId === userId)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || String(a.id).localeCompare(String(b.id)));

// Never send password hashes back to the app.
const publicUser = ({ passwordHash, password, ...user }) => user;

// Same response for register, login and Google login: a 30-day token plus the profile.
const sessionResponse = user => ({
  success: true,
  token: jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '30d' }),
  user: publicUser(user),
  contacts: contactsOf(user.id),
  permissions: ROLE_PERMISSIONS[user.role] || [],
});

const findByEmail = email => dataStore.find('users', u => u.email.toLowerCase() === String(email).trim().toLowerCase());

const buildLocation = location =>
  location && Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude))
    ? {
        address: String(location.address || '').trim(),
        latitude: Number(location.latitude),
        longitude: Number(location.longitude),
        updatedAt: new Date().toISOString(),
        isEditedOnce: false,
      }
    : undefined;

const register = async (req, res) => {
  try {
    // `role` is deliberately not read from the request: otherwise anyone could register as super_admin.
    const { name, email, password, phone, address, location } = req.body;

    const error = firstError(validateName(name), validateEmail(email), validatePhone(phone), validatePassword(password));
    if (error) return res.status(400).json({ success: false, message: error });

    if (findByEmail(email)) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists. Please log in.' });
    }

    const userLocation = buildLocation(location);
    const newUser = {
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash: await bcrypt.hash(password, 10),
      phone: normalizePhone(phone),
      role: 'user',
      location: userLocation ? { ...userLocation, address: String(address || userLocation.address).trim() } : undefined,
      homeAddress: String(address || '').trim(),
      createdAt: new Date().toISOString(),
    };

    dataStore.push('users', newUser);
    res.status(201).json(sessionResponse(newUser));
  } catch (err) {
    console.error('[AuthController.register] Error:', err);
    res.status(500).json({ success: false, message: 'Could not create the account. Please try again.' });
  }
};

const login = async (req, res) => {
  try {
    const { email, password, location } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    let user = findByEmail(email);

    // The same message for "no such user" and "wrong password" so attackers cannot
    // find out which emails are registered.
    const isMatch = user && user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    // Keep the last known location up to date; the saved home address is not touched.
    const loginLocation = buildLocation(location);
    if (loginLocation) {
      user =
        dataStore.update('users', u => u.id === user.id, u => ({
          ...u,
          location: { ...loginLocation, address: u.location?.address || u.homeAddress || '', isEditedOnce: !!u.location?.isEditedOnce },
        })) || user;
    }

    res.json(sessionResponse(user));
  } catch (err) {
    console.error('[AuthController.login] Error:', err);
    res.status(500).json({ success: false, message: 'Could not log in. Please try again.' });
  }
};

// Google sign-in: the app sends the ID token it got from Google. We ask Google to verify it
// (no extra library needed) and check it was issued for our own app before trusting the email.
const googleLogin = async (req, res) => {
  try {
    const { idToken } = req.body;
    const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
    if (!clientId) {
      return res.status(503).json({ success: false, message: 'Google sign-in is not configured on the server.' });
    }
    if (!idToken) {
      return res.status(400).json({ success: false, message: 'Missing Google token.' });
    }

    const googleRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
      signal: AbortSignal.timeout(8000),
    });
    const info = await googleRes.json();
    const validIssuer = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
    if (!googleRes.ok || info.aud !== clientId || !validIssuer || info.email_verified !== 'true') {
      return res.status(401).json({ success: false, message: 'Google sign-in failed. Please try again.' });
    }

    // Google has verified this email address, so linking it to an existing account is safe.
    let user = dataStore.find('users', u => u.googleId === info.sub) || findByEmail(info.email);
    if (user && !user.googleId) {
      user = dataStore.update('users', u => u.id === user.id, u => ({ ...u, googleId: info.sub })) || user;
    }
    if (!user) {
      user = {
        id: `usr-${Date.now()}`,
        name: info.name || info.email.split('@')[0],
        email: info.email.toLowerCase(),
        googleId: info.sub,
        phone: '',
        role: 'user',
        createdAt: new Date().toISOString(),
      };
      dataStore.push('users', user);
    }

    res.json(sessionResponse(user));
  } catch (err) {
    console.error('[AuthController.googleLogin] Error:', err.message);
    res.status(502).json({ success: false, message: 'Could not reach Google. Check your connection and try again.' });
  }
};

const getProfile = (req, res) => {
  // verifyAuth has already loaded the logged-in user.
  res.json({
    success: true,
    user: publicUser(req.user),
    contacts: contactsOf(req.user.id),
    permissions: ROLE_PERMISSIONS[req.user.role] || [],
  });
};

const updateProfile = (req, res) => {
  const { name, phone, address, location } = req.body;
  const current = req.user;

  const error = firstError(
    name !== undefined ? validateName(name) : null,
    phone !== undefined ? validatePhone(phone) : null
  );
  if (error) return res.status(400).json({ success: false, message: error });

  // Product rule kept from the original app: the saved location may be edited only once.
  const wantsLocationChange = location !== undefined || address !== undefined;
  if (wantsLocationChange && current.location?.isEditedOnce) {
    return res.status(400).json({ success: false, message: 'Your saved location can only be changed once.' });
  }
  if (wantsLocationChange && !String(address ?? location?.address ?? '').trim()) {
    return res.status(400).json({ success: false, message: 'Enter an address.' });
  }

  const updated = dataStore.update('users', u => u.id === current.id, u => {
    const next = { ...u };
    if (name !== undefined) next.name = name.trim();
    if (phone !== undefined) next.phone = normalizePhone(phone);
    if (wantsLocationChange) {
      const newAddress = String(address ?? location?.address).trim();
      const rawLat = Number(location?.latitude);
      const rawLng = Number(location?.longitude);
      const hasValidLat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90;
      const hasValidLng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180;
      next.location = {
        address: newAddress,
        latitude: hasValidLat ? rawLat : Number(u.location?.latitude ?? 0),
        longitude: hasValidLng ? rawLng : Number(u.location?.longitude ?? 0),
        updatedAt: new Date().toISOString(),
        isEditedOnce: true,
      };
      next.homeAddress = newAddress;
    }
    return next;
  });

  res.json({ success: true, message: 'Profile updated.', user: publicUser(updated) });
};

// ---------- Emergency contacts (always limited to the logged-in user) ----------

const validateContact = ({ name, phone }) => firstError(validateName(name), validatePhone(phone));

const isDuplicatePhone = (userId, phone, exceptId) =>
  dataStore.find('contacts', c => c.userId === userId && c.phone === phone && c.id !== exceptId);

// Exactly one primary contact: clear the flag on all others.
const makePrimary = (userId, contactId) => {
  for (const c of dataStore.filter('contacts', c => c.userId === userId && c.isPrimary && c.id !== contactId)) {
    dataStore.update('contacts', x => x.id === c.id, x => ({ ...x, isPrimary: false }));
  }
  dataStore.update('contacts', x => x.id === contactId, x => ({ ...x, isPrimary: true }));
};

const getEmergencyContacts = (req, res) => {
  const contacts = contactsOf(req.user.id);
  res.json({ success: true, count: contacts.length, contacts });
};

const addEmergencyContact = (req, res) => {
  const userId = req.user.id;
  const { name, phone, relation, isPrimary } = req.body;

  const error = validateContact(req.body);
  if (error) return res.status(400).json({ success: false, message: error });

  const existing = contactsOf(userId);
  if (existing.length >= MAX_CONTACTS) {
    return res.status(400).json({ success: false, message: `You can add up to ${MAX_CONTACTS} contacts.` });
  }
  const normalized = normalizePhone(phone);
  if (isDuplicatePhone(userId, normalized)) {
    return res.status(409).json({ success: false, message: 'This number is already in your contacts.' });
  }

  const contact = {
    id: `cnt-${Date.now()}`,
    userId,
    name: name.trim(),
    phone: normalized,
    relation: String(relation || '').trim(),
    isPrimary: false,
    createdAt: new Date().toISOString(),
  };
  dataStore.push('contacts', contact);
  // The first contact is primary automatically, so there is always someone to call first.
  if (isPrimary || existing.length === 0) makePrimary(userId, contact.id);

  res.status(201).json({ success: true, message: 'Contact added.', contacts: contactsOf(userId) });
};

const updateEmergencyContact = (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  const { name, phone, relation } = req.body;

  if (!dataStore.find('contacts', c => c.id === id && c.userId === userId)) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }
  const error = validateContact(req.body);
  if (error) return res.status(400).json({ success: false, message: error });

  const normalized = normalizePhone(phone);
  if (isDuplicatePhone(userId, normalized, id)) {
    return res.status(409).json({ success: false, message: 'This number is already in your contacts.' });
  }

  dataStore.update('contacts', c => c.id === id && c.userId === userId, c => ({
    ...c,
    name: name.trim(),
    phone: normalized,
    relation: String(relation || '').trim(),
  }));
  res.json({ success: true, message: 'Contact updated.', contacts: contactsOf(userId) });
};

const setPrimaryContact = (req, res) => {
  const userId = req.user.id;
  if (!dataStore.find('contacts', c => c.id === req.params.id && c.userId === userId)) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }
  makePrimary(userId, req.params.id);
  res.json({ success: true, message: 'Primary contact updated.', contacts: contactsOf(userId) });
};

const removeEmergencyContact = (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  // Match the owner too, so one user cannot delete another user's contacts.
  const contact = dataStore.find('contacts', c => c.id === id && c.userId === userId);
  if (!contact) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }
  dataStore.delete('contacts', c => c.id === id && c.userId === userId);

  // If the primary was deleted, promote the next contact so one is always primary.
  const remaining = contactsOf(userId);
  if (contact.isPrimary && remaining.length > 0) makePrimary(userId, remaining[0].id);

  res.json({ success: true, message: 'Contact deleted.', contacts: contactsOf(userId) });
};

module.exports = {
  register,
  login,
  googleLogin,
  getProfile,
  updateProfile,
  getEmergencyContacts,
  addEmergencyContact,
  updateEmergencyContact,
  setPrimaryContact,
  removeEmergencyContact,
};
