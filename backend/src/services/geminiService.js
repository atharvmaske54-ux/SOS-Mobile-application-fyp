// gemini-2.5-flash was retired for new API keys (Google returns 404). Override with GEMINI_MODEL if needed.
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const SYSTEM_INSTRUCTION = [
  'You are the GuardianX AI Safety Assistant inside a personal safety mobile application.',
  'Provide calm, practical, concise, safety-first guidance (3-6 short bullet points or 2 short paragraphs max).',
  'Relevant app features you can suggest: Manual/Hold SOS, Voice-Activated SOS, Fake Call deterrence, Safety Check-In Timer, Journey Monitoring, Live Location Sharing, Safe Route Map, and Nearby Emergency Services.',
  'Indian emergency helplines: 112 (National Emergency), 1091 (Women Helpline), 100 (Police), 108 (Ambulance).',
  'Never claim that you have already contacted police or sent an SOS automatically—tell the user which button to tap.',
  'If the user appears to be in immediate danger, prioritize calling 112/1091, triggering SOS, moving to a well-lit public place, or using Fake Call.',
].join(' ');

function suggestActions(text) {
  const lower = String(text || '').toLowerCase();
  if (
    lower.includes('sos') ||
    lower.includes('danger') ||
    lower.includes('unsafe') ||
    lower.includes('follow') ||
    lower.includes('stalk') ||
    lower.includes('help') ||
    lower.includes('threat')
  ) {
    return [
      { label: 'Trigger SOS', action: 'sos' },
      { label: 'Start Fake Call', action: 'fake_call' },
      { label: 'Call 112', action: 'call_112' },
    ];
  }
  if (lower.includes('police') || lower.includes('hospital') || lower.includes('fire') || lower.includes('nearby')) {
    return [
      { label: 'Nearby Help', action: 'nearby_services' },
      { label: 'Call 112', action: 'call_112' },
      { label: 'Open Safety Map', action: 'open_map' },
    ];
  }
  if (lower.includes('route') || lower.includes('map') || lower.includes('walk') || lower.includes('zone') || lower.includes('area')) {
    return [
      { label: 'Open Safety Map', action: 'open_map' },
      { label: 'Start Journey Monitor', action: 'start_journey' },
      { label: 'Safety Check-In', action: 'start_companion' },
    ];
  }
  if (lower.includes('legal') || lower.includes('right') || lower.includes('helpline') || lower.includes('1091')) {
    return [
      { label: 'Call 1091 Women Helpline', action: 'call_1091' },
      { label: 'Call 112 Emergency', action: 'call_112' },
      { label: 'Emergency Contacts', action: 'contacts' },
    ];
  }
  return [
    { label: 'Open Safety Map', action: 'open_map' },
    { label: 'Nearby Help', action: 'nearby_services' },
    { label: 'Emergency Contacts', action: 'contacts' },
  ];
}

function buildFallbackReply(message, fallbackReason) {
  const lower = String(message || '').toLowerCase();

  if (
    lower.includes('sos') ||
    lower.includes('danger') ||
    lower.includes('unsafe') ||
    lower.includes('help') ||
    lower.includes('following') ||
    lower.includes('stalk')
  ) {
    return {
      success: true,
      source: 'GuardianX Offline Safety Fallback',
      aiProvider: 'fallback',
      isFallback: true,
      fallbackReason,
      title: '🚨 Emergency Safety Guidance (Fallback)',
      reply:
        'If you feel threatened or unsafe right now:\n' +
        '1. Open the SOS tab (hold 3 seconds) or tap SOS on Home to alert your emergency contacts with GPS.\n' +
        '2. Use Fake Call to deter someone nearby.\n' +
        '3. Move toward a well-lit store, transit station, or security desk.\n' +
        '4. Call 112 (Emergency) or 1091 (Women Helpline) immediately if in danger.',
      actions: suggestActions(lower),
    };
  }

  if (lower.includes('legal') || lower.includes('right') || lower.includes('fir')) {
    return {
      success: true,
      source: 'GuardianX Offline Safety Fallback',
      aiProvider: 'fallback',
      isFallback: true,
      fallbackReason,
      title: '⚖️ Safety Rights & Helplines (Fallback)',
      reply:
        '• Zero FIR: You can report a cognizable offence at any police station regardless of jurisdiction.\n' +
        '• 24/7 Helplines: National Emergency 112, Women Helpline 1091, Police 100, Ambulance 108.\n' +
        '• Keep trusted contacts updated in GuardianX and share your live location when travelling late.',
      actions: suggestActions(lower),
    };
  }

  if (lower.includes('police') || lower.includes('hospital') || lower.includes('fire') || lower.includes('nearby')) {
    return {
      success: true,
      source: 'GuardianX Offline Safety Fallback',
      aiProvider: 'fallback',
      isFallback: true,
      fallbackReason,
      title: '🏥 Nearby Emergency Services (Fallback)',
      reply:
        'Use Nearby Help on the Map tab (or tap below) to locate nearby police stations, hospitals, and fire stations with distances and directions. In an immediate emergency, dial 112.',
      actions: suggestActions(lower),
    };
  }

  return {
    success: true,
    source: 'GuardianX Offline Safety Fallback',
    aiProvider: 'fallback',
    isFallback: true,
    fallbackReason,
    title: '🛡️ GuardianX Safety Fallback',
    reply:
      'Live Gemini AI is currently unavailable, so this is a built-in safety fallback. You can check safe routes on the Map tab, start a Safety Check-In or Journey Monitor, find Nearby Help, or trigger SOS anytime.',
    actions: suggestActions(lower),
  };
}

async function generateSafetyChatReply({ message, latitude, longitude, nearbyZoneSummary }) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return buildFallbackReply(message, 'missing_api_key');
  }

  const model = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const contextParts = [];
  if (Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))) {
    contextParts.push(`User coordinates: ${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)}.`);
  }
  if (nearbyZoneSummary) {
    contextParts.push(`Nearby risk context: ${nearbyZoneSummary}`);
  }
  const userContent = contextParts.length > 0
    ? `${contextParts.join(' ')}\nUser question: ${message}`
    : message;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userContent }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 450,
        },
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (response.status === 429) {
      console.warn('[GeminiService] Rate limited (HTTP 429), returning safe fallback.');
      return buildFallbackReply(message, 'rate_limited');
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.warn(`[GeminiService] Gemini API HTTP ${response.status}: ${errText.slice(0, 200)}`);
      return buildFallbackReply(message, 'api_error');
    }

    const payload = await response.json();
    const parts = payload?.candidates?.[0]?.content?.parts;
    const reply = Array.isArray(parts)
      ? parts.map(p => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim()
      : '';

    if (!reply) {
      console.warn('[GeminiService] Empty Gemini response, returning safe fallback.');
      return buildFallbackReply(message, 'empty_response');
    }

    return {
      success: true,
      source: 'Gemini AI',
      aiProvider: 'gemini',
      isFallback: false,
      model,
      title: '✨ GuardianX Gemini AI',
      reply,
      actions: suggestActions(`${message}\n${reply}`),
    };
  } catch (err) {
    console.warn('[GeminiService] Request failed:', err.message);
    return buildFallbackReply(message, err.name === 'TimeoutError' ? 'timeout' : 'network_error');
  }
}

module.exports = {
  generateSafetyChatReply,
  buildFallbackReply,
  suggestActions,
};
