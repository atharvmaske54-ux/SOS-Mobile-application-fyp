const dataStore = require('../store/dataStore');

const findActiveUserJourney = (userId, journeyId) => {
  if (journeyId) {
    return dataStore.find('companionJourneys', j => j.id === journeyId && j.userId === userId && j.status === 'active');
  }
  return dataStore.find('companionJourneys', j => j.userId === userId && j.status === 'active');
};

const startCompanionJourney = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const userName = req.user?.name || 'Authorized User';

  const {
    destinationName,
    startLocationName,
    durationMinutes,
    latitude,
    longitude,
    shareWithContacts,
  } = req.body || {};

  const parsedDuration = durationMinutes === undefined ? 30 : Number(durationMinutes);
  if (!Number.isFinite(parsedDuration) || parsedDuration <= 0 || parsedDuration > 720) {
    return res.status(400).json({
      success: false,
      message: 'Expected journey duration must be between 1 and 720 minutes.',
    });
  }
  const duration = Math.round(parsedDuration);

  // Close any prior active journeys for this user so at most one journey is active at a time.
  const priorActive = dataStore.filter('companionJourneys', j => j.userId === userId && j.status === 'active');
  const nowIso = new Date().toISOString();
  for (const prev of priorActive) {
    dataStore.update(
      'companionJourneys',
      j => j.id === prev.id,
      j => ({ ...j, status: 'completed', completedAt: nowIso })
    );
  }

  const startTime = new Date();
  const expectedEndTime = new Date(startTime.getTime() + duration * 60 * 1000);
  const linkId = Math.random().toString(36).substring(2, 10);
  const liveShareUrl = `https://saferoute.app/track/${linkId}`;

  const cleanStart = String(startLocationName || '').trim() || 'Current Location';
  const cleanDest = String(destinationName || '').trim();
  const hasCoords = Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));

  const journeyId = `JOURNEY-${Date.now()}`;
  const newJourney = {
    id: journeyId,
    userId,
    userName,
    startLocationName: cleanStart,
    ...(cleanDest ? { destinationName: cleanDest } : { destinationName: '' }),
    durationMinutes: duration,
    startTime: startTime.toISOString(),
    expectedEndTime: expectedEndTime.toISOString(),
    status: 'active', // 'active' | 'completed' | 'sos_triggered'
    liveShareUrl,
    shareWithContacts: !!shareWithContacts,
    lastCheckIn: startTime.toISOString(),
    ...(hasCoords ? { startCoordinates: { latitude: Number(latitude), longitude: Number(longitude) } } : {}),
  };

  dataStore.push('companionJourneys', newJourney);

  res.status(201).json({
    success: true,
    message: `Companion safety timer started for ${duration} minutes.`,
    journey: newJourney,
  });
};

const checkIn = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const { journeyId, extendMinutes } = req.body || {};

  const journey = findActiveUserJourney(userId, journeyId);
  if (!journey) {
    return res.status(404).json({ success: false, message: 'No active companion journey found.' });
  }

  const extension = parseInt(extendMinutes, 10) || 0;
  const baseTime = Math.max(Date.now(), new Date(journey.expectedEndTime).getTime());
  const newEndTime = new Date(baseTime + extension * 60 * 1000);

  const updated = dataStore.update(
    'companionJourneys',
    j => j.id === journey.id,
    j => ({
      ...j,
      lastCheckIn: new Date().toISOString(),
      expectedEndTime: newEndTime.toISOString(),
      durationMinutes: j.durationMinutes + extension,
    })
  );

  res.json({
    success: true,
    message: 'Safety check-in verified. Timer extended.',
    journey: updated,
  });
};

const completeJourney = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const { journeyId } = req.body || {};

  const journey = findActiveUserJourney(userId, journeyId);
  if (!journey) {
    return res.status(404).json({ success: false, message: 'No active journey found to complete.' });
  }

  const updated = dataStore.update(
    'companionJourneys',
    j => j.id === journey.id,
    j => ({
      ...j,
      status: 'completed',
      completedAt: new Date().toISOString(),
    })
  );

  res.json({
    success: true,
    message: 'Safely arrived at destination! Companion timer stopped.',
    journey: updated,
  });
};

const expireJourney = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const { journeyId, latitude, longitude, locationAddress } = req.body || {};

  const journey = findActiveUserJourney(userId, journeyId);
  if (!journey) {
    return res.status(404).json({ success: false, message: 'No active journey found.' });
  }

  dataStore.update(
    'companionJourneys',
    j => j.id === journey.id,
    j => ({
      ...j,
      status: 'sos_triggered',
      expiredAt: new Date().toISOString(),
    })
  );

  const hasReqCoords =
    latitude !== undefined &&
    longitude !== undefined &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));
  const hasStartCoords =
    Number.isFinite(Number(journey.startCoordinates?.latitude)) &&
    Number.isFinite(Number(journey.startCoordinates?.longitude));
  const lat = hasReqCoords ? Number(latitude) : hasStartCoords ? Number(journey.startCoordinates.latitude) : null;
  const lon = hasReqCoords ? Number(longitude) : hasStartCoords ? Number(journey.startCoordinates.longitude) : null;
  const destLabel = journey.destinationName ? ` to ${journey.destinationName}` : '';

  const sosId = `SOS-EXPIRED-${Date.now()}`;
  const sosSession = {
    id: sosId,
    userId,
    userName: journey.userName,
    mode: 'timer_expired',
    status: 'active',
    latitude: lat,
    longitude: lon,
    locationAddress: locationAddress || `Journey Timer Expired En-Route${destLabel}`,
    authorityAlerted: 'Campus Emergency Dispatch Control',
    triggeredAt: new Date().toISOString(),
  };

  dataStore.push('sosSessions', sosSession);

  res.status(201).json({
    success: true,
    message: 'Companion timer expired without check-in! Emergency SOS triggered automatically.',
    sosSession,
  });
};

const getStatus = (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const activeJourney = dataStore.find('companionJourneys', j => j.userId === userId && j.status === 'active');

  res.json({
    success: true,
    hasActiveJourney: !!activeJourney,
    journey: activeJourney || null,
  });
};

module.exports = {
  startCompanionJourney,
  checkIn,
  completeJourney,
  expireJourney,
  getStatus,
};
