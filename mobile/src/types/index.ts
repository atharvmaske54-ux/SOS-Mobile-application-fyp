// Typed data models shared by screens, services and the backend responses.
// Only the features in the final GuardianX feature list are modelled here.

export type LatLng = { latitude: number; longitude: number };

export type User = {
  id: string;
  name: string;
  email: string;
  // Empty for accounts created with Google until the user adds one.
  phone: string;
  homeAddress?: string;
  location?: LatLng & { address?: string; updatedAt?: string; isEditedOnce?: boolean };
};

// A saved risk-zone warning, shown on the Alerts screen.
export type RiskAlert = {
  id: string;
  zoneId: string;
  zoneName: string;
  riskLevel: RiskLevel;
  distanceMeters: number;
  timestamp: string;
};

export type EmergencyContact = {
  id: string;
  name: string;
  phone: string;
  relation: string;
  // The primary contact is called first and listed first in SOS messages.
  isPrimary: boolean;
};

// Thresholds from the spec: 0–34 Low, 35–59 Medium, 60–74 High, 75–100 Critical.
export type RiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

// A zone as returned by the backend (or the USE_MOCK engine), already scored for "now".
export type RiskZone = {
  id: string;
  name: string;
  center: LatLng;
  radiusMeters: number;
  policeStation?: string;
  weightedCrime: number; // W
  cityAverageW: number;
  crimeScore: number; // 0–100
  surroundingsScore: number; // 0–100
  baseScore: number; // 0.7 × crime + 0.3 × surroundings, before the time factor
  timeFactor: number; // 1.0, 1.15 or 1.3
  timePeriod: 'day' | 'evening' | 'night';
  riskScore: number; // 0–100, after the time factor
  riskLevel: RiskLevel;
  source?: string;
  // Short reason, e.g. "High crime region + poorly lit roads" (real-data zones only).
  reason?: string;
  // e.g. "exact (OSM police station)" or "approx (area centre from Nominatim)".
  locationSource?: string;
  // True until the zone's numbers are checked against a real source.
  isSample: boolean;
};

export type RouteLabel = 'Safest' | 'Fastest' | 'Recommended';
export type TravelMode = 'walking' | 'driving';

// Colour of a part of the route: safe = green, alert = yellow (Medium), care = red (High/Critical).
export type RouteBand = 'safe' | 'alert' | 'care';

export type RouteStretch = {
  band: RouteBand;
  zoneIds: string[];
  areaName: string;
  startM: number; // metres from the start of the route
  endM: number;
  lengthM: number;
  tip: string;
};

// A place to go to for help or company, from OpenStreetMap.
export type SafeSpot = LatLng & {
  id: string;
  type: 'police' | 'hospital' | 'open_late';
  label: string; // e.g. "Police station", "Pharmacy"
  name: string;
  hours?: string; // opening hours as written in OpenStreetMap
  distanceMeters: number;
};

export type SafeRoute = {
  id: string;
  labels: RouteLabel[]; // one route can be both Safest and Fastest
  coordinates: LatLng[];
  distanceKm: number;
  durationMin: number;
  routeRisk: number;
  riskLevel: RiskLevel;
  zonesCrossed: Pick<RiskZone, 'id' | 'name' | 'riskLevel' | 'riskScore' | 'center' | 'radiusMeters'>[];
  // The four fields below come from the backend (routeInsights.js); missing in USE_MOCK mode.
  segments?: { band: RouteBand; coordinates: LatLng[] }[];
  stretches?: RouteStretch[];
  policeNearby?: SafeSpot[]; // police within 500 m of the route
  summary?: string; // e.g. "Mostly safe · 1 take-care stretch near Kurla (400 m)"
  // Set on detour routes: the point the route was sent through to avoid a zone.
  via?: LatLng;
  // Rule-based text; replaced by the Gemini explanation when that succeeds (Phase 6).
  explanation: string;
  // Turn-by-turn steps from OSRM (steps=true), used by the in-app Navigation screen.
  steps?: NavStep[];
};

// One OSRM manoeuvre, e.g. { type: 'turn', modifier: 'left', name: 'MG Road' }.
export type NavStep = {
  type: string;
  modifier: string;
  name: string;
  exit?: number;
  distanceM: number;
  location: LatLng;
};

export type Place = LatLng & { id: string; name: string; address: string };

export type NearbyPlaceType = 'police' | 'hospital' | 'fire_station';

export type NearbyPlace = LatLng & {
  id: string;
  name: string;
  type: NearbyPlaceType;
  distanceMeters: number;
};

export type SafetyGroup = {
  id: string;
  name: string;
  members: { id: string; name: string; phone: string; lastLocation?: LatLng & { updatedAt: string } }[];
};

export type ChatMessage = {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  // App actions the assistant suggests, e.g. open the map or start a check-in.
  actions?: { label: string; action: string }[];
};

// Standard shape returned by every function in services/.
export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type LiveShareStatus = 'active' | 'stopped' | 'expired';

export type LiveShareSession = {
  id: string;
  shareToken: string;
  userId: string;
  userName?: string;
  status: LiveShareStatus;
  durationMinutes: 15 | 30 | 60;
  startedAt: string;
  expiresAt: string;
  trackingUrl: string;
  lastLocation?: LatLng & { accuracy?: number; updatedAt: string };
};

export type CheckInTimerState = {
  id: string;
  durationMinutes: number;
  startedAt: number;
  endTime: number;
  sosTriggered?: boolean;
};

export type CompanionJourneyStatus = 'active' | 'completed' | 'sos_triggered';

export type CompanionJourney = {
  id: string;
  userId: string;
  userName?: string;
  startLocationName: string;
  destinationName?: string;
  durationMinutes: number;
  startTime: string;
  expectedEndTime: string;
  status: CompanionJourneyStatus;
  liveShareUrl?: string;
  shareWithContacts?: boolean;
  lastCheckIn?: string;
  completedAt?: string;
  startCoordinates?: LatLng;
};

export type FakeCallCategory = 'Family' | 'Friend' | 'Campus Security' | 'Academic' | 'Custom';

export type FakeCallCaller = {
  id: string;
  name: string;
  category: FakeCallCategory;
  subtitle: string;
  lineLabel: string;
  initials: string;
  avatarColor: string;
  audioScript: string;
};

export type ScheduledFakeCall = {
  sessionId: string;
  caller: FakeCallCaller;
  delaySeconds: number;
  scheduledAt: number;
  triggerAt: number;
  notificationId?: string | null;
  triggered?: boolean;
};

export type VoiceSosSettings = {
  enabled: boolean;
  phrase: string;
};

export type VoiceListeningState =
  | 'disabled'
  | 'idle'
  | 'listening_foreground'
  | 'paused_background'
  | 'confirming'
  | 'sos_active'
  | 'unavailable'
  | 'permission_denied'
  | 'error';

export type SosSession = {
  id: string;
  userId: string;
  mode: 'instant' | 'silent' | 'voice' | 'timer_expired';
  status: 'active' | 'resolved' | 'cancelled';
  latitude: number | null;
  longitude: number | null;
  locationAddress: string;
  contactsNotified: { id?: string; name: string; phone: string; relation?: string; status: string; timestamp: string }[];
  trackingUrl?: string;
  triggeredAt: string;
};
