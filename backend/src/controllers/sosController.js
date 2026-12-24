const dataStore = require('../store/dataStore');

const ALLOWED_MODES = ['instant', 'silent', 'voice', 'timer_expired'];

// An SOS sent while the phone was offline is uploaded later, with the time it really happened.
// Accepts only a sensible past time (up to 7 days old); anything else means "now".
const MAX_SOS_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const resolveTriggeredAt = value => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  const age = Date.now() - time;
  return new Date(age >= 0 && age <= MAX_SOS_AGE_MS ? time : Date.now()).toISOString();
};

const triggerSOS = (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const existingActive = dataStore.find('sosSessions', s => s.userId === userId && s.status === 'active');
    if (existingActive) {
      return res.status(409).json({
        success: false,
        message: 'An emergency SOS session is already active.',
        sosSession: existingActive
      });
    }

    const userName = req.user?.name || 'Authorized User';
    const userPhone = req.user?.phone || '';
    const collegeId = req.user?.collegeId || 'col-uom';

    const {
      mode, // 'instant' | 'silent' | 'voice' | 'timer_expired'
      latitude,
      longitude,
      locationAddress,
      batteryLevel,
      audioClip
    } = req.body || {};

    const resolvedMode = ALLOWED_MODES.includes(mode) ? mode : 'instant';
    const hasCoords =
      typeof latitude === 'number' &&
      Number.isFinite(latitude) &&
      typeof longitude === 'number' &&
      Number.isFinite(longitude);
    const lat = hasCoords ? latitude : null;
    const lon = hasCoords ? longitude : null;
    const addr =
      typeof locationAddress === 'string' && locationAddress.trim()
        ? locationAddress.trim()
        : hasCoords
          ? `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`
          : 'Location unavailable';

    // Fetch user's real emergency contacts only — never fabricate placeholder contacts.
    const userContacts = dataStore.filter('contacts', c => c.userId === userId);
    const broadcastList = userContacts.map(c => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      relation: c.relation || '',
      status: 'Recorded',
      timestamp: new Date().toISOString()
    }));

    const sosId = `SOS-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newSosSession = {
      id: sosId,
      userId,
      userName,
      userPhone,
      collegeId,
      mode: resolvedMode,
      status: 'active', // 'active' | 'resolved' | 'cancelled'
      latitude: lat,
      longitude: lon,
      locationAddress: addr,
      batteryLevel: batteryLevel || null,
      audioClipUrl: audioClip || null,
      contactsNotified: broadcastList,
      authorityAlerted: 'Campus Security Incident Control Room',
      trackingUrl: `https://saferoute.app/track/sos-${sosId}`,
      triggeredAt: resolveTriggeredAt(req.body?.triggeredAt),
      locationHistory: hasCoords
        ? [{ latitude: lat, longitude: lon, timestamp: new Date().toISOString() }]
        : []
    };

    dataStore.push('sosSessions', newSosSession);

    // Also auto-generate an urgent incident alert scoped to the user and security responders
    dataStore.push('alerts', {
      id: `ALERT-SOS-${Date.now()}`,
      userId,
      isPrivate: true,
      title: `🚨 EMERGENCY SOS ACTIVATED (${resolvedMode.toUpperCase()})`,
      category: 'Emergency SOS Broadcast',
      channel: 'incident',
      desc: `Distress alert triggered by ${userName} near ${addr}.`,
      type: 'danger',
      severity: 'Critical',
      time: 'Just now',
      createdAt: new Date().toISOString()
    });

    res.status(201).json({
      success: true,
      message: 'Emergency SOS session recorded and dispatched.',
      sosSession: newSosSession
    });
  } catch (err) {
    console.error('[SOSController.triggerSOS] Error:', err);
    res.status(500).json({ success: false, message: 'Failed to dispatch SOS alert' });
  }
};

const updateLiveLocation = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const { sosId, latitude, longitude, address } = req.body || {};

  const latNum = Number(latitude);
  const lngNum = Number(longitude);
  const hasValidCoords =
    latitude !== undefined &&
    longitude !== undefined &&
    Number.isFinite(latNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    Number.isFinite(lngNum) &&
    lngNum >= -180 &&
    lngNum <= 180;

  if (!hasValidCoords && typeof address !== 'string') {
    return res.status(400).json({ success: false, message: 'Valid GPS coordinates or address are required.' });
  }

  let activeSession = null;
  if (sosId) {
    activeSession = dataStore.find(
      'sosSessions',
      s => s.id === sosId && (s.userId === userId || req.user?.role === 'super_admin')
    );
  } else {
    activeSession = dataStore.find('sosSessions', s => s.userId === userId && s.status === 'active');
  }

  if (!activeSession) {
    return res.status(404).json({ success: false, message: 'No active SOS session found to update.' });
  }

  const updatedSession = dataStore.update(
    'sosSessions',
    s => s.id === activeSession.id,
    s => {
      const locHist = [...(s.locationHistory || [])];
      if (hasValidCoords) {
        locHist.push({ latitude: latNum, longitude: lngNum, timestamp: new Date().toISOString() });
      }
      return {
        ...s,
        latitude: hasValidCoords ? latNum : s.latitude,
        longitude: hasValidCoords ? lngNum : s.longitude,
        locationAddress: typeof address === 'string' && address.trim() ? address.trim() : s.locationAddress,
        locationHistory: locHist,
        lastUpdatedAt: new Date().toISOString()
      };
    }
  );

  res.json({
    success: true,
    message: 'Live location updated for SOS distress tracking',
    sosSession: updatedSession
  });
};

// POST /sos/call-log – saves one automatic call attempt (target, time, result) in the SOS record.
// It belongs to the user's newest SOS that started before the call. saved: false means that SOS is
// not on the server yet, so the app keeps the entry and tries again later.
const addCallLog = (req, res) => {
  const userId = req.user?.id;
  const { id, target, label, time, result, testMode } = req.body || {};
  const calledAt = Number(time);
  if (!id || !target || !result || !Number.isFinite(calledAt)) {
    return res.status(400).json({ success: false, message: 'Call id, target, time and result are required.' });
  }
  const text = (value, max) => String(value ?? '').slice(0, max);

  const session = dataStore
    .filter('sosSessions', s => s.userId === userId && Date.parse(s.triggeredAt) <= calledAt + 60000)
    .sort((a, b) => Date.parse(b.triggeredAt) - Date.parse(a.triggeredAt))[0];
  // An SOS from long before the call is a different emergency.
  if (!session || calledAt - Date.parse(session.triggeredAt) > 60 * 60 * 1000) return res.json({ success: true, saved: false });

  const call = {
    id: text(id, 60), target: text(target, 20), label: text(label, 120),
    time: new Date(calledAt).toISOString(), result: text(result, 200), testMode: testMode === true,
  };
  dataStore.update('sosSessions', s => s.id === session.id, s => ({
    ...s,
    calls: [...(s.calls || []).filter(c => c.id !== call.id), call], // the same entry sent twice is kept once
  }));
  res.json({ success: true, saved: true });
};

const cancelSOS = (req, res) => {
  const userId = req.user?.id;
  const { sosId, reason } = req.body || {};

  let activeSession = null;
  if (sosId) {
    activeSession = dataStore.find(
      'sosSessions',
      s => s.id === sosId && (s.userId === userId || req.user?.role === 'super_admin') && s.status === 'active'
    );
  } else {
    activeSession = dataStore.find('sosSessions', s => s.userId === userId && s.status === 'active');
  }

  if (!activeSession) {
    return res.status(404).json({ success: false, message: 'No active SOS session found.' });
  }

  const updatedSession = dataStore.update(
    'sosSessions',
    s => s.id === activeSession.id,
    s => ({
      ...s,
      status: 'resolved',
      cancelledAt: new Date().toISOString(),
      cancellationReason: reason || 'User deactivated SOS safely',
      resolutionNotes: 'User confirmed safe and deactivated distress alarm.'
    })
  );

  res.json({
    success: true,
    message: 'SOS distress session deactivated safely.',
    sosSession: updatedSession
  });
};

const getActiveSOS = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const activeSession = dataStore.find('sosSessions', s => s.userId === userId && s.status === 'active');

  res.json({
    success: true,
    hasActiveSOS: !!activeSession,
    sosSession: activeSession || null
  });
};

const getSOSHistory = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const history = dataStore.filter('sosSessions', s => s.userId === userId || req.user?.role === 'super_admin');
  res.json({ success: true, count: history.length, data: history });
};

module.exports = {
  addCallLog,
  triggerSOS,
  updateLiveLocation,
  cancelSOS,
  getActiveSOS,
  getSOSHistory
};
