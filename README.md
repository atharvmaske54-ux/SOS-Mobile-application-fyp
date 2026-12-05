# GuardianX — Personal Safety & Emergency Assistance Application

GuardianX is a full-stack personal safety and emergency assistance application built with **React Native (Expo SDK 57, Expo Router, TypeScript)** and **Node.js / Express 5 / MongoDB Atlas**.

---

## 1. System Architecture

```text
+-------------------------------------------------------------------+
|                   GuardianX Mobile & Web Client                   |
|        Expo SDK 57 · React Native 0.86 · Expo Router · TS         |
|  - Auth & Profile (Email/JWT + Google Sign-In dev build)          |
|  - Home Dashboard, Risk Map, Safe Routing, Nearby Emergency Help  |
|  - Manual SOS (Tap / 3s Hold), Quick Dial, Voice-Activated SOS    |
|  - Fake Call (Presets, Custom, Schedule, Offline Ringtone/Vib)    |
|  - Safety Check-In Timer, Journey Monitor, Live Location Sharing  |
|  - 200m Risk-Zone Alerts & Safety Assistant Modal                 |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST JSON (Bearer JWT)
                                  v
+-------------------------------------------------------------------+
|                   GuardianX Express 5 Backend API                 |
|                  Node.js 24 · JWT · bcryptjs · RBAC               |
|  - /api/v1/auth        (Register, Login, Google OAuth, Contacts)  |
|  - /api/v1/sos         (Trigger, Active, History, Update, Cancel) |
|  - /api/v1/fake-calls  (Presets, Schedule, Trigger, Cancel)       |
|  - /api/v1/companion   (Journey Start, Check-In, Complete, Expire)|
|  - /api/v1/live-share  (Start, Update, Stop, Public /track/:token)|
|  - /api/v1/map         (Search, Safe Route, Nearby Services)      |
|  - /api/v1/risk        (Scored Risk Zones, Gemini AI Safety Chat) |
|  - /api/v1/alerts      (Scoped Community & Safety Alerts)         |
|  - /api/v1/incidents   (Anonymous/Named Safety Incident Reports)  |
+--------+-------------------------+--------------------+-----------+
         |                         |                    |
         v                         v                    v
+-----------------+    +-----------------------+   +----------------+
|  MongoDB Atlas  |    |   Google Gemini API   |   | OpenStreetMap  |
|  (Mongoose 9 +  |    |  (Backend-only key,   |   | Nominatim/OSRM |
| db_store.json   |    |   429/error fallback) |   |   & Overpass   |
|    fallback)    |    +-----------------------+   +----------------+
+-----------------+
```

---

## 2. GuardianX Modules

1. **Registration & Authentication (`auth/register.tsx`, `auth/login.tsx`, `authController.js`)**: Email/password registration and login with `bcryptjs` hashing, `JWT` (`30d`), validation, and optional Google Sign-In (`@react-native-google-signin/google-signin` on Android dev build).
2. **User Profile (`(tabs)/settings.tsx`)**: View/edit name and phone, view device permissions (Location, Microphone, SMS), light/dark theme toggle, and one-time saved home location lock.
3. **Emergency Contacts (`contacts.tsx`)**: Up to 10 trusted contacts with primary-contact designation, phone normalization (`+91`), offline AsyncStorage cache, and direct `tel:` calling.
4. **Home Map (`(tabs)/map.tsx`, `MapCanvas.tsx`)**: Interactive Google Map (`react-native-maps`, `PROVIDER_GOOGLE`) on Android with live GPS, zone circles, legend, and recenter control (`MapCanvas.web.tsx` placeholder on Web).
5. **Risk Zones (`riskScoring.js`, `zoneService.js`, `ZoneDetails.tsx`)**: Deterministic formula (`0.7 × crime + 0.3 × surroundings`, scaled by time-of-day factor `×1.0` day, `×1.15` evening, `×1.3` night) scoring zones into Low/Medium/High/Critical.
6. **Safe Navigation (`safeRouting.js`, `routingService.ts`, `RouteCard.tsx`)**: Destination search via Nominatim, OSRM walking/driving routes sampled every ~75 m, zone detour calculation, `Safest`/`Fastest`/`Recommended` ranking, and Google Maps turn-by-turn handoff.
7. **Manual SOS (`(tabs)/index.tsx`, `(tabs)/sos.tsx`, `sosService.ts`)**: Instant SOS on Home and 3-second Hold-to-SOS on the SOS tab, recording active SOS sessions on `/api/v1/sos/trigger` with GPS coordinates, SMS composer dispatch, and `"I'm Safe — Resolve SOS"` completion.
8. **Quick Dial (`(tabs)/sos.tsx`, `AIChatbotFloating.tsx`)**: One-tap emergency dialing for `112` (Emergency), `1091` (Women Helpline), `100` (Police), and `108` (Ambulance).
9. **Risk-Zone Alerts (`alertHistoryService.ts`, `alerts.tsx`, `AppContext.tsx`)**: Foreground proximity monitoring within 200 m of non-sample High/Critical risk zones with 30-minute per-zone deduplication and local alert history.
10. **Live Location Sharing (`share-location.tsx`, `locationShareController.js`)**: 15/30/60-minute live GPS tracking sessions with random share tokens, public `/track/:token` web viewer, manual stop, and automatic expiry (`HTTP 410`).
11. **Safety Check-In Timer (`check-in.tsx`, `trackingTimers.ts`)**: 5/10/15/30-minute countdown with 30-second warning alert and single-trigger automatic SOS dispatch on expiry.
12. **Journey Monitoring (`journey.tsx`, `companionController.js`)**: Start/extend/complete trips with GPS start address detection and Home screen status banner.
13. **Gemini AI Safety Assistant (`geminiService.js`, `AIChatbotFloating.tsx`)**: Backend-only `GEMINI_API_KEY` integration with location/risk context, HTTP 429/error handling, and explicit `aiProvider: 'gemini' | 'fallback'` transparency.
14. **Nearby Emergency Services (`nearby-services.tsx`, `mapController.js`)**: Authenticated `/api/v1/map/nearby` lookup via OpenStreetMap Overpass for nearby `police`, `hospital`, and `fire_station` locations with category filters, distance sorting, phone call (when available), and Google Maps directions.
15. **Group Safety (`(tabs)/group.tsx`)**: Safety Circle roster displaying trusted contacts, primary-contact quick call, and Group SMS with live GPS location.
16. **Fake Call (`fake-call.tsx`, `incoming-call.tsx`, `fakeCallController.js`)**: Presets (`Family`, `Friend`, `Campus Security`), custom caller names, `0s`/`10s`/`1m`/`5m` scheduling, cancellation, persistent schedule sync, offline bundled `ringtone.wav` (`expo-audio`), vibration, call duration timer, and `expo-notifications` background notification fallback.
17. **Voice-Activated SOS (`voice-sos.tsx`, `voiceRecognitionService.ts`, `voiceSos.ts`)**: Configurable activation phrase, foreground-only speech recognition (`expo-speech-recognition` in Android Development Build; safe fallback notice in Expo Go), 15 s cooldown, 5 s cancel confirmation countdown, and integration with `/api/v1/sos/trigger` (`mode: 'voice'`).
18. **Incident Reporting (`report-incident.tsx`, `incidentController.js`, `Incident.js`)**: Submit safety hazards or incidents anonymously or by name with optional GPS coordinates and view submitted report status in "My Submitted Reports".

---

## 3. Database Design

When `MONGO_URI` is configured in `backend/.env`, Mongoose connects to MongoDB Atlas and synchronizes collections via `backend/src/store/dataStore.js` (with `backend/src/database/db_store.json` as an offline/local fallback):

| Model / Collection | File | Purpose |
|---|---|---|
| `User` (`users`) | `backend/src/models/User.js` | User profiles, `passwordHash`, `googleId`, `role`, saved `location` (`isEditedOnce`) |
| `Contact` (`contacts`) | `backend/src/models/Contact.js` | User-scoped emergency contacts (`userId`, `phone`, `isPrimary`) |
| `SOS` (`sosSessions`) | `backend/src/models/SOS.js` | Active/resolved SOS sessions, mode, coordinates, `contactsNotified`, `locationHistory` |
| `FakeCall` (`fakeCalls`) | `backend/src/models/FakeCall.js` | Scheduled/triggered/cancelled fake call sessions per `userId` |
| `Companion` (`companionJourneys`) | `backend/src/models/Companion.js` | Active/completed/expired journey monitoring records |
| `LiveShare` (`liveShares`) | `backend/src/models/LiveShare.js` | Live location sharing sessions, `shareToken`, `lastLocation`, `locationHistory` |
| `RiskZone` (`riskzones`) | `backend/src/models/RiskZone.js` | GeoJSON `2dsphere`-indexed Mumbai risk zones with crime & surroundings inputs |
| `Alert` (`alerts`) | `backend/src/models/Alert.js` | Community alerts and user-scoped private SOS alerts (`isPrivate`, `userId`) |
| `Incident` (`incidents`) | `backend/src/models/Incident.js` | Anonymous or named safety hazard/incident reports (`reporterId`, status workflow) |
| `College` (`colleges`) | `backend/src/models/College.js` | Campus/institution safety metadata |

---

## 4. API Reference (`/api/v1`)

| Group | Method & Path | Auth | Description |
|---|---|---|---|
| **Health** | `GET /health`, `GET /api/v1/health` | Public | Server status, `db` status, and `storageMode` (`mongodb` vs `json_fallback`) |
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/google` | Public | Account creation, login, Google ID token verification |
| **Profile** | `GET /auth/profile`, `GET /auth/me`, `PUT /auth/profile` | JWT | Fetch/update profile & one-time location lock |
| **Contacts** | `GET/POST /auth/contacts`, `PUT/DELETE /auth/contacts/:id`, `PATCH /auth/contacts/:id/primary` | JWT | User-isolated emergency contacts CRUD |
| **SOS** | `POST /sos/trigger`, `POST /sos/location-update`, `POST /sos/cancel`, `GET /sos/active`, `GET /sos/history` | JWT | Trigger (`instant`/`voice`/`timer_expired`), update, resolve, query |
| **Fake Call** | `GET /fake-calls/presets`, `GET /fake-calls/scheduled`, `POST /fake-calls/schedule`, `POST /fake-calls/trigger`, `POST /fake-calls/cancel` | JWT | Presets, scheduling, triggering, cancellation (also `/fake-call/*`) |
| **Journey** | `POST /companion/start`, `POST /companion/check-in`, `POST /companion/complete`, `POST /companion/expire`, `GET /companion/status` | JWT | Journey lifecycle |
| **Live Share** | `POST /live-share/start`, `POST /live-share/update`, `POST /live-share/stop`, `GET /live-share/active` | JWT | Start/stream/stop live location sharing |
| **Live Track** | `GET /api/v1/live-share/track/:token`, `GET /track/:token` | Public | Public live tracking JSON and HTML viewer |
| **Map** | `GET /map/search`, `POST /map/safe-route`, `GET /map/nearby` | JWT | Nominatim place search, OSRM safe routes, Overpass emergency places |
| **Risk & AI** | `GET /risk/zones`, `POST /risk/chat` | JWT | Scored risk zones & Gemini AI safety assistant |
| **Alerts** | `GET /alerts`, `POST /alerts/read`, `POST /alerts` | JWT | Scoped safety alerts |
| **Incidents** | `POST /incidents`, `GET /incidents/my-reports`, `GET /incidents/:id` | JWT | Submit and track safety incident reports |

---

## 5. Installation & Environment Configuration

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and set:
- `PORT=5000`
- `NODE_ENV=development`
- `MONGO_URI=<your MongoDB Atlas connection string>`
- `JWT_SECRET=<random 96-char hex string>`
- `GOOGLE_WEB_CLIENT_ID=<Google OAuth Web application client ID>`
- `GEMINI_API_KEY=<Google AI Studio Gemini API key>`

```bash
cd backend
npm install
npm run seed:zones   # requires MONGO_URI
npm start
```

Run automated tests:

```bash
cd backend
npm test
```

### Mobile (`mobile/.env`)

Copy `mobile/.env.example` to `mobile/.env` and set:
- `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:5000/api/v1` (use `http://localhost:5000/api/v1` for web/emulator)
- `GOOGLE_MAPS_API_KEY=<Android-restricted Google Maps SDK key>`
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<same Web client ID as backend>`

```bash
cd mobile
npm install
npx expo start
```

---

## 6. Android Development Build Setup

Live microphone speech recognition (`expo-speech-recognition`), native Google Maps (`react-native-maps`), and native Google Sign-In (`@react-native-google-signin/google-signin`) require an **Android Development Build** rather than Expo Go:

1. Install Android Studio & Android SDK Platform + Build-Tools, and configure `ANDROID_HOME` and `adb`.
2. Ensure `GOOGLE_MAPS_API_KEY` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` are set in `mobile/.env`.
3. Connect an Android device via USB (USB debugging enabled) or launch an Android emulator, then run:
   ```bash
   cd mobile
   npx expo prebuild --platform android
   npx expo run:android
   ```
   Or build an installable preview APK via EAS Build (`eas build --platform android --profile preview`).

---

## 7. Known Limitations & Future Scope

- **External Credentials Required:** Live MongoDB Atlas persistence, live Gemini AI replies, Google Maps tiles, and Google Sign-In require valid credentials in `.env`.
- **Foreground-Only Voice Recognition:** `expo-speech-recognition` operates while GuardianX is in the foreground and pauses when backgrounded.
- **Fake Call Background OS Constraints:** Delayed calls use `expo-notifications` local notifications when the app is backgrounded; lock-screen full-screen takeover requires native Android `ConnectionService` / iOS `CallKit`.
- **Future Scope:** Dedicated low-power wake-word engine inside an Android foreground service, `ConnectionService`/`CallKit` integration, verified municipal crime datasets, and automated multi-channel push/SMS gateway integration.
