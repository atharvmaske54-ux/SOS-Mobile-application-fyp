const crypto = require('crypto');
const dataStore = require('../store/dataStore');

const ALLOWED_DURATIONS = [15, 30, 60];
const MAX_HISTORY_POINTS = 200;

const parseCoords = (latitude, longitude) => {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
};

const isSessionExpired = (session, now = Date.now()) => {
  if (!session || !session.expiresAt) return true;
  return now >= new Date(session.expiresAt).getTime();
};

const expireIfNeeded = (session) => {
  if (!session) return null;
  if (session.status === 'active' && isSessionExpired(session)) {
    return dataStore.update(
      'liveShares',
      s => s.id === session.id,
      s => ({
        ...s,
        status: 'expired',
        expiredAt: new Date().toISOString(),
      })
    );
  }
  return session;
};

const buildTrackingUrl = (req, shareToken) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = req.get('host');
  return host ? `${proto}://${host}/track/${shareToken}` : `/track/${shareToken}`;
};

const startSession = (req, res) => {
  const userId = req.user.id;
  const userName = req.user.name || 'GuardianX User';
  const { durationMinutes, latitude, longitude, accuracy } = req.body;

  const duration = Number(durationMinutes);
  if (!ALLOWED_DURATIONS.includes(duration)) {
    return res.status(400).json({
      success: false,
      message: 'Sharing duration must be 15, 30, or 60 minutes.',
    });
  }

  const coords = parseCoords(latitude, longitude);
  if (!coords) {
    return res.status(400).json({
      success: false,
      message: 'Valid GPS coordinates (latitude and longitude) are required to start live sharing.',
    });
  }

  // Invalidate any previous active sessions for this user so only one session is active at a time.
  const previousActive = dataStore.filter('liveShares', s => s.userId === userId && s.status === 'active');
  const nowIso = new Date().toISOString();
  for (const prev of previousActive) {
    dataStore.update(
      'liveShares',
      s => s.id === prev.id,
      s => ({ ...s, status: 'stopped', stoppedAt: nowIso })
    );
  }

  const now = Date.now();
  const shareToken = crypto.randomBytes(12).toString('hex');
  const id = `LSHARE-${now}-${crypto.randomBytes(3).toString('hex')}`;
  const startedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + duration * 60 * 1000).toISOString();
  const trackingUrl = buildTrackingUrl(req, shareToken);

  const initialPoint = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    ...(Number.isFinite(Number(accuracy)) ? { accuracy: Number(accuracy) } : {}),
    updatedAt: startedAt,
  };

  const session = {
    id,
    shareToken,
    userId,
    userName,
    status: 'active',
    durationMinutes: duration,
    startedAt,
    expiresAt,
    trackingUrl,
    lastLocation: initialPoint,
    locationHistory: [{ latitude: coords.latitude, longitude: coords.longitude, timestamp: startedAt }],
  };

  dataStore.push('liveShares', session);

  res.status(201).json({
    success: true,
    message: `Live location sharing started for ${duration} minutes.`,
    session,
  });
};

const updateLocation = (req, res) => {
  const userId = req.user.id;
  const { sessionId, latitude, longitude, accuracy } = req.body;

  const coords = parseCoords(latitude, longitude);
  if (!coords) {
    return res.status(400).json({
      success: false,
      message: 'Valid GPS coordinates (latitude and longitude) are required.',
    });
  }

  let session = sessionId
    ? dataStore.find('liveShares', s => s.id === sessionId && s.userId === userId)
    : dataStore.find('liveShares', s => s.userId === userId && s.status === 'active');

  if (!session) {
    return res.status(404).json({
      success: false,
      expired: true,
      message: 'Live location sharing session not found.',
    });
  }

  session = expireIfNeeded(session);

  if (session.status !== 'active') {
    return res.status(410).json({
      success: false,
      expired: true,
      status: session.status,
      message: 'Live location sharing session has ended or expired.',
    });
  }

  const nowIso = new Date().toISOString();
  const updatedLocation = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    ...(Number.isFinite(Number(accuracy)) ? { accuracy: Number(accuracy) } : {}),
    updatedAt: nowIso,
  };

  const updated = dataStore.update(
    'liveShares',
    s => s.id === session.id,
    s => {
      const history = [...(s.locationHistory || []), { latitude: coords.latitude, longitude: coords.longitude, timestamp: nowIso }];
      return {
        ...s,
        lastLocation: updatedLocation,
        locationHistory: history.slice(-MAX_HISTORY_POINTS),
      };
    }
  );

  res.json({
    success: true,
    message: 'Live location updated.',
    session: updated,
  });
};

const stopSession = (req, res) => {
  const userId = req.user.id;
  const { sessionId, reason } = req.body || {};

  let session = sessionId
    ? dataStore.find('liveShares', s => s.id === sessionId && s.userId === userId)
    : dataStore.find('liveShares', s => s.userId === userId && s.status === 'active');

  if (!session) {
    return res.status(404).json({
      success: false,
      message: 'No active live location sharing session found.',
    });
  }

  session = expireIfNeeded(session);
  if (session.status !== 'active') {
    return res.json({
      success: true,
      message: 'Live location sharing session is already inactive.',
      session,
    });
  }

  const nextStatus = reason === 'expired' ? 'expired' : 'stopped';
  const nowIso = new Date().toISOString();
  const updated = dataStore.update(
    'liveShares',
    s => s.id === session.id,
    s => ({
      ...s,
      status: nextStatus,
      ...(nextStatus === 'expired' ? { expiredAt: nowIso } : { stoppedAt: nowIso }),
    })
  );

  res.json({
    success: true,
    message: nextStatus === 'expired' ? 'Live location sharing session expired.' : 'Live location sharing stopped.',
    session: updated,
  });
};

const getActiveSession = (req, res) => {
  const userId = req.user.id;
  const activeSessions = dataStore.filter('liveShares', s => s.userId === userId && s.status === 'active');

  let active = null;
  for (const s of activeSessions) {
    const checked = expireIfNeeded(s);
    if (checked && checked.status === 'active' && !active) {
      active = checked;
    }
  }

  res.json({
    success: true,
    hasActiveSession: !!active,
    session: active,
  });
};

const getPublicTracking = (req, res) => {
  const { token } = req.params;
  let session = dataStore.find('liveShares', s => s.shareToken === token);

  if (!session) {
    return res.status(404).json({
      success: false,
      active: false,
      message: 'Tracking link is invalid or does not exist.',
    });
  }

  session = expireIfNeeded(session);

  if (session.status !== 'active') {
    return res.status(410).json({
      success: false,
      active: false,
      status: session.status,
      message: 'This live location sharing session has stopped or expired.',
    });
  }

  res.json({
    success: true,
    active: true,
    session: {
      id: session.id,
      userName: session.userName,
      status: session.status,
      durationMinutes: session.durationMinutes,
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      lastLocation: session.lastLocation,
      locationCount: (session.locationHistory || []).length,
    },
  });
};

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderTrackingPage = (req, res) => {
  const { token } = req.params;
  let session = dataStore.find('liveShares', s => s.shareToken === token);
  if (!session) {
    return res.status(404).send('<!doctype html><html><body style="font-family:sans-serif;padding:24px;"><h2>Invalid Tracking Link</h2><p>This live location session could not be found.</p></body></html>');
  }

  session = expireIfNeeded(session);
  if (session.status !== 'active') {
    return res.status(410).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;"><h2>Live Location Sharing Ended</h2><p>This sharing session has ${escapeHtml(session.status)} and is no longer active.</p></body></html>`);
  }

  const lat = session.lastLocation?.latitude;
  const lng = session.lastLocation?.longitude;
  const mapsUrl = Number.isFinite(lat) && Number.isFinite(lng) ? `https://maps.google.com/?q=${lat},${lng}` : '#';

  res.status(200).send(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>GuardianX Live Location</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #F7F6E5; color: #36064D; padding: 24px; margin: 0; }
    .card { max-width: 480px; margin: 24px auto; background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .badge { display: inline-block; background: #DCFCE7; color: #16A34A; font-weight: 700; padding: 4px 10px; border-radius: 999px; font-size: 12px; }
    .btn { display: inline-block; background: #36064D; color: #fff; text-decoration: none; padding: 12px 18px; border-radius: 10px; font-weight: 700; margin-top: 16px; }
    .muted { color: #6B7280; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge" id="statusBadge">LIVE TRACKING ACTIVE</span>
    <h2>${escapeHtml(session.userName)}</h2>
    <p id="coords">Coordinates: ${escapeHtml(lat?.toFixed?.(6))}, ${escapeHtml(lng?.toFixed?.(6))}</p>
    <p class="muted" id="updated">Last updated: ${escapeHtml(session.lastLocation?.updatedAt || session.startedAt)}</p>
    <p class="muted">Expires at: ${escapeHtml(session.expiresAt)}</p>
    <a class="btn" id="mapsLink" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
  </div>
  <script>
    setInterval(async () => {
      try {
        const res = await fetch('/api/v1/live-share/track/${escapeHtml(token)}');
        const data = await res.json();
        if (!res.ok || !data.active) {
          document.getElementById('statusBadge').textContent = 'SESSION ENDED';
          document.getElementById('statusBadge').style.background = '#FEE2E2';
          document.getElementById('statusBadge').style.color = '#DC2626';
          return;
        }
        const loc = data.session.lastLocation;
        if (loc) {
          document.getElementById('coords').textContent = 'Coordinates: ' + loc.latitude.toFixed(6) + ', ' + loc.longitude.toFixed(6);
          document.getElementById('updated').textContent = 'Last updated: ' + loc.updatedAt;
          document.getElementById('mapsLink').href = 'https://maps.google.com/?q=' + loc.latitude + ',' + loc.longitude;
        }
      } catch (e) {}
    }, 10000);
  </script>
</body>
</html>`);
};

module.exports = {
  startSession,
  updateLocation,
  stopSession,
  getActiveSession,
  getPublicTracking,
  renderTrackingPage,
};

