const dataStore = require('../store/dataStore');

const ALLOWED_CATEGORIES = ['Family', 'Friend', 'Campus Security', 'Academic', 'Custom'];

const PRESET_CALLERS = [
  {
    id: 'preset-mom',
    name: 'Mom',
    category: 'Family',
    subtitle: 'Family Member',
    lineLabel: 'Simulated Family Call',
    initials: 'M',
    avatarColor: '#6D28D9',
    audioScript: 'Hey! Where are you right now? I am waiting near the gate, stay on the line with me.'
  },
  {
    id: 'preset-dad',
    name: 'Dad',
    category: 'Family',
    subtitle: 'Family Member',
    lineLabel: 'Simulated Family Call',
    initials: 'D',
    avatarColor: '#2563EB',
    audioScript: 'Hi, I just arrived outside. Keep talking to me until you reach the main entrance.'
  },
  {
    id: 'preset-friend',
    name: 'Riya (Friend)',
    category: 'Friend',
    subtitle: 'Close Friend',
    lineLabel: 'Simulated Friend Call',
    initials: 'R',
    avatarColor: '#059669',
    audioScript: 'Hey! I am already waiting for you at the bus stop. Are you on your way?'
  },
  {
    id: 'preset-security',
    name: 'Campus Security Desk',
    category: 'Campus Security',
    subtitle: 'Campus Safety Patrol',
    lineLabel: 'Simulated Campus Security Line',
    initials: 'CS',
    avatarColor: '#DC2626',
    audioScript: 'This is Campus Security checking in on your route. Stay on this call while you walk to the checkpoint.'
  }
];

const getInitials = (name) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const getPresets = (req, res) => {
  res.json({
    success: true,
    count: PRESET_CALLERS.length,
    presets: PRESET_CALLERS
  });
};

const triggerFakeCall = (req, res) => {
  const userId = req.user?.id;
  const {
    callerPresetId,
    customCallerName,
    category,
    delaySeconds = 0,
    customVoiceScript
  } = req.body || {};

  const numericDelay = Number(delaySeconds);
  if (!Number.isFinite(numericDelay) || numericDelay < 0 || numericDelay > 3600) {
    return res.status(400).json({
      success: false,
      message: 'delaySeconds must be a number between 0 and 3600.'
    });
  }

  let caller = callerPresetId ? PRESET_CALLERS.find(p => p.id === callerPresetId) : null;

  if (!caller && customCallerName !== undefined) {
    const trimmedName = String(customCallerName).trim();
    if (!trimmedName) {
      return res.status(400).json({
        success: false,
        message: 'Caller name cannot be empty.'
      });
    }
    if (trimmedName.length > 60) {
      return res.status(400).json({
        success: false,
        message: 'Caller name must be 60 characters or fewer.'
      });
    }

    const resolvedCategory = ALLOWED_CATEGORIES.includes(category) ? category : 'Custom';
    caller = {
      id: `custom-${Date.now()}`,
      name: trimmedName,
      category: resolvedCategory,
      subtitle: resolvedCategory === 'Custom' ? 'Custom Caller' : resolvedCategory,
      lineLabel: `Simulated ${resolvedCategory} Call`,
      initials: getInitials(trimmedName),
      avatarColor: '#36064D',
      audioScript: String(customVoiceScript || 'Hey, I am waiting for you outside. Please stay on the line.').trim()
    };
  }

  if (!caller && callerPresetId) {
    return res.status(404).json({
      success: false,
      message: 'Selected caller preset was not found.'
    });
  }

  if (!caller) {
    caller = PRESET_CALLERS[0];
  }

  // Cancel any prior pending scheduled fake calls for this user so only one schedule stays active.
  if (userId) {
    const existing = dataStore.filter('fakeCalls', fc => fc.userId === userId && fc.status === 'scheduled');
    for (const item of existing) {
      dataStore.update(
        'fakeCalls',
        fc => fc.sessionId === item.sessionId,
        fc => ({ ...fc, status: 'cancelled', cancelledAt: new Date().toISOString() })
      );
    }
  }

  const now = Date.now();
  const scheduledTime = new Date(now + numericDelay * 1000).toISOString();
  const sessionId = `FCALL-${now}-${Math.random().toString(36).slice(2, 6)}`;

  const fakeCallSession = {
    id: sessionId,
    sessionId,
    userId,
    caller,
    delaySeconds: numericDelay,
    scheduledTime,
    status: numericDelay > 0 ? 'scheduled' : 'triggered',
    isSimulated: true,
    createdAt: new Date(now).toISOString(),
    action: 'INITIATE_SIMULATED_CALL_UI'
  };

  dataStore.push('fakeCalls', fakeCallSession);

  res.json({
    success: true,
    message:
      numericDelay > 0
        ? `Fake call from ${caller.name} scheduled in ${numericDelay} seconds.`
        : `Fake call configured for ${caller.name}`,
    fakeCallSession
  });
};

const getScheduledFakeCalls = (req, res) => {
  const userId = req.user?.id;
  const active = dataStore.filter(
    'fakeCalls',
    fc => fc.userId === userId && fc.status === 'scheduled' && new Date(fc.scheduledTime).getTime() > Date.now()
  );
  res.json({
    success: true,
    scheduled: active[0] || null,
    count: active.length
  });
};

const cancelFakeCall = (req, res) => {
  const userId = req.user?.id;
  const { sessionId } = req.body || {};

  const target = sessionId
    ? dataStore.find('fakeCalls', fc => fc.sessionId === sessionId && fc.userId === userId)
    : dataStore.find('fakeCalls', fc => fc.userId === userId && fc.status === 'scheduled');

  if (!target) {
    return res.status(404).json({
      success: false,
      message: 'No active scheduled fake call found.'
    });
  }

  const updated = dataStore.update(
    'fakeCalls',
    fc => fc.sessionId === target.sessionId,
    fc => ({
      ...fc,
      status: 'cancelled',
      cancelledAt: new Date().toISOString()
    })
  );

  res.json({
    success: true,
    message: 'Scheduled fake call cancelled.',
    fakeCallSession: updated
  });
};

module.exports = {
  getPresets,
  triggerFakeCall,
  getScheduledFakeCalls,
  cancelFakeCall
};
