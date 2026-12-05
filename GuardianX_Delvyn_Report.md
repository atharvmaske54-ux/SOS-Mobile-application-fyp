# GUARDIANX — FINAL YEAR PROJECT REPORT CONTRIBUTION

**Author:** Delvyn  
**Project:** GuardianX — Personal Safety and Emergency Assistance Application  
**Assigned Responsibilities:** Fake Call, Voice-Activated SOS, Complete 18-Module Testing, and Documentation  
**Platform Stack:** React Native (Expo SDK 57, Expo Router, TypeScript) + Node.js / Express 5  

---

## 1. Fake Call Feature Description

The Fake Call module enables a user to simulate an incoming telephone call entirely within the GuardianX application to safely disengage from uncomfortable, suspicious, or potentially unsafe social situations without placing an actual carrier phone call.

### Key Capabilities Implemented
- **Caller Profiles & Categories:** Supports predefined caller presets across `Family` (`Mom`, `Dad`), `Friend` (`Riya (Friend)`), and `Campus Security` (`Campus Security Desk`), as well as custom caller names and category selection (`Family`, `Friend`, `Campus Security`, `Academic`, `Custom`).
- **Privacy-Safe Profiles:** All hardcoded placeholder phone numbers (such as `+91 98200 ...`) and real emergency hotline numbers were removed from preset caller profiles so simulated callers cannot be mistaken for real contacts.
- **Immediate & Delayed Scheduling:** Users can trigger a simulated call immediately (`0s`) or schedule it after `10 seconds`, `1 minute` (`60s`), or `5 minutes` (`300s`), and can cancel any pending scheduled call at any time from the setup screen or the Home screen banner.
- **Realistic Incoming Call Interface:** Displays caller name, caller initials avatar, simulated line label, pulsing ring animation, offline bundled ringtone playback, repeating device vibration, **Accept** / **Decline** controls, active call duration timer (`M:SS`), **Mute** / **Speaker** toggles, conversation prompt script, and **End Call** control.

---

## 2. Fake Call System Workflow

```text
[Fake Call Setup (/fake-call)]
   │
   ├─► Fetch presets via GET /api/v1/fake-calls/presets (fallback to local defaults if offline)
   ├─► User selects preset or enters custom caller name + category
   ├─► User selects timing: Now (0s), 10s, 1m (60s), or 5m (300s)
   │
   ├─► POST /api/v1/fake-calls/trigger (0s) or POST /api/v1/fake-calls/schedule (>0s)
   │
   ├─► [If 0s] ──► Navigate directly to /incoming-call
   │
   └─► [If >0s] ─► Store ScheduledFakeCall in AppContext + AsyncStorage
                      ├─► Schedule OS local notification fallback via expo-notifications
                      ├─► Run 500ms foreground interval + AppState resume check
                      ├─► User may cancel via Cancel button (clears timer, AsyncStorage, notification, backend)
                      └─► On triggerAt (guarded by single-trigger sessionId Set) ─► Open /incoming-call
                                                                                        │
                                              ┌─────────────────────────────────────────┴─────────────────────────────────────────┐
                                              ▼                                                                                   ▼
                                     [Decline / Auto-60s / Back]                                                               [Accept]
                                              │                                                                                   │
                                              ▼                                                                                   ▼
                           Stop ringtone + cancel vibration immediately                                     Stop ringtone + vibration immediately
                                      Navigate back safely                                                  Start live call timer + show prompt
                                                                                                                  [End Call] ─► Navigate back
```

---

## 3. Fake Call Frontend Implementation

### Core Files
- **`mobile/src/logic/fakeCall.ts`**: Pure TypeScript domain helpers including `FAKE_CALL_CATEGORIES`, `FAKE_CALL_DELAYS`, `DEFAULT_FAKE_CALL_PRESETS`, `getCallerInitials`, `buildCustomCaller`, `formatCallDuration`, `formatScheduleCountdown`, and `evaluateFakeCallSchedule` (which enforces a single-trigger guard per `sessionId`).
- **`mobile/src/services/fakeCallService.ts`**: Connects to the backend through `apiRequest` (`/fake-calls/presets`, `/fake-calls/schedule`, `/fake-calls/trigger`, `/fake-calls/cancel`) and integrates `expo-notifications` (`scheduleFakeCallNotification`, `cancelFakeCallNotification`) for local notification fallback on Android/iOS.
- **`mobile/src/context/AppContext.tsx`**: Manages global `scheduledFakeCall` state, persists pending schedules in `AsyncStorage` (`StorageKeys.scheduledFakeCall`), reconciles overdue schedules on `AppState` foreground resume, handles notification tap routing to `/incoming-call`, and guarantees at most one call fires per schedule using `triggeredFakeCallIdsRef`.
- **`mobile/src/app/fake-call.tsx`**: Implements the themed setup UI (`Screen`, `Card`, `TextField`, `AppButton`, `Badge`) with category filtering, preset cards, custom caller input, active countdown card with **Cancel Scheduled Call**, timing options, and an explicit platform note explaining foreground timers vs. OS background notification behavior.
- **`mobile/src/app/incoming-call.tsx`**: Implements the full-screen call simulation UI using `expo-audio` (`useAudioPlayer` + `setAudioModeAsync({ playsInSilentMode: true })`) with a locally bundled offline audio asset (`mobile/assets/audio/ringtone.wav`) and `Vibration.vibrate([1000, 1000], true)`. Cleanup (`stopRingtoneAndVibration`) executes synchronously on Accept, Decline, End Call, `beforeRemove` navigation events, 60-second auto-decline timeout, and component unmount to prevent audio/vibration leaks.
- **`mobile/src/app/(tabs)/index.tsx` & `mobile/src/app/_layout.tsx`**: Displays a live Fake Call Scheduled banner on the Home screen and registers `incoming-call` as a `fullScreenModal` with the floating AI chatbot hidden while on the call screen.

---

## 4. Fake Call Backend Integration

### Files Updated
- **`backend/src/controllers/fakeCallController.js`**:
  - Replaced placeholder phone numbers in `PRESET_CALLERS` with safe caller metadata (`id`, `name`, `category`, `subtitle`, `lineLabel`, `initials`, `avatarColor`, `audioScript`).
  - Added strict request validation in `triggerFakeCall` (`delaySeconds` finite between `0` and `3600`, trimmed `customCallerName` `1..60` characters, validated `category`).
  - Automatically cancels any prior `'scheduled'` fake call belonging to the same authenticated `req.user.id` when creating a new schedule.
  - Added `getScheduledFakeCalls` (`GET /scheduled`) and `cancelFakeCall` (`POST /cancel`) with user-ownership checks.
- **`backend/src/routes/fakeCallRoutes.js`**:
  - Preserved `verifyAuth` and `checkPermission('schedule_fake_call')` middleware on scheduling/trigger/cancel routes (`GET /presets`, `GET /scheduled`, `POST /schedule`, `POST /trigger`, `POST /cancel`).
- **`backend/src/models/FakeCall.js` & `backend/src/store/dataStore.js`**:
  - Added `FakeCall` Mongoose model and included `fakeCalls` (along with `sosSessions`, `companionJourneys`, `liveShares`, `alerts`, `users`, and `contacts`) in MongoDB Atlas synchronization so scheduled/triggered fake calls persist across backend restarts.
- **`backend/src/server.js`**:
  - Kept `/api/v1/fake-call` mounted for backward compatibility and mounted `/api/v1/fake-calls` to the same router so both route forms resolve consistently.

---

## 5. Voice-Activated SOS Description

The Voice-Activated SOS module allows users to trigger an emergency SOS alert hands-free by speaking a configurable activation phrase while GuardianX is active in the foreground. It is designed with strict accidental-activation safeguards and integrates directly with GuardianX's existing SOS dispatch pipeline rather than duplicating emergency logic.

### Key Capabilities Implemented
- **Voice SOS Settings Screen (`/voice-sos`)**: Enable/disable toggle, live listening status badge, microphone & speech recognition status display, custom activation phrase editor with validation and default reset (`"help me guardian"`), active emergency SOS status card, and a non-emergency **Test Recognition** mode.
- **Accidental Activation Safeguards**:
  - Minimum phrase length/word validation (`validateVoicePhrase`) to block short words that could occur in casual conversation.
  - Word-boundary phrase matching (`matchesActivationPhrase`) after lowercase and punctuation normalization.
  - 15-second cooldown (`VOICE_SOS_COOLDOWN_MS`) and synchronous in-flight/active-session locks (`shouldAcceptVoiceTrigger`) to prevent repeated triggers from interim/final speech events.
  - **5-Second Grace Confirmation Countdown**: When the activation phrase is detected, listening pauses and a 5-second countdown begins (`Cancel — False Alarm` or `Send SOS Now`) before dispatching the real emergency alert.
  - Duplicate simultaneous SOS prevention on both frontend and backend (`HTTP 409` if an active SOS session already exists for the user).

---

## 6. Voice-Recognition Workflow

```text
[Voice SOS Enabled & App in Foreground]
   │
   ├─► Check runtime availability (voiceRecognitionService.getSpeechRecognitionAvailability)
   │      ├─► Expo Go / unsupported device ─► State: 'unavailable' (Dev Build required)
   │      └─► Development Build / Web ─────► Check & request mic + speech permissions
   │                                            ├─► Denied ─► State: 'permission_denied'
   │                                            └─► Granted ─► Start foreground recognition
   │                                                           │
   ├─► App moved to background ──► Stop recognizer immediately ──► State: 'paused_background'
   │
   └─► Speech 'result' event ──► matchesActivationPhrase(transcript, voiceSosPhrase)?
                                    ├─► No ─► Keep listening in foreground
                                    └─► Yes & shouldAcceptVoiceTrigger()
                                           │
                                           ▼
                                [State: 'confirming' (5s countdown)]
                                  ├─► User taps "Cancel — False Alarm" ─► Reset + cooldown
                                  └─► Countdown reaches 0 OR "Send SOS Now"
                                         │
                                         ▼
                           dispatchEmergencySOS({ mode: 'voice', ... })
                                         │
                             ┌───────────┴───────────┐
                             ▼                       ▼
                      [Backend Failure]       [Backend Success]
                     Show real error;        Update activeSosSession;
                     do not fake SOS         State: 'sos_active';
                                             Allow "I'm Safe — Resolve SOS"
```

---

## 7. Voice SOS Integration With the Existing SOS System

Voice-Activated SOS reuses GuardianX's existing emergency infrastructure end-to-end:
1. **Location Retrieval**: Calls `sosService.getLatestAvailableLocation` (using `expo-location` high-accuracy GPS, last-known fallback, and `reverseGeocode`) when dispatching.
2. **Backend Dispatch**: Calls `sosService.dispatchEmergencySOS({ mode: 'voice', contacts, fallbackCoords })`, which posts to the existing `POST /api/v1/sos/trigger` endpoint with `mode: 'voice'`.
3. **Contact Notification**: Uses the user's real configured contacts from `AppContext` (`contactsRef.current`) via `expo-sms` when SMS is available, and uses the backend `contacts` store (`contactsNotified`) without fabricating placeholder contacts.
4. **Failure Transparency**: In `sosService.ts`, `mode: 'voice'` treats backend dispatch failures (`!backendRes.ok`) as a failed SOS result and surfaces the exact server error message to the user rather than displaying a false success alert.
5. **Session Synchronization & Resolution**: `AppContext` calls `GET /api/v1/sos/active` via `sosService.getActiveSOS()` on sign-in and foreground resume, prevents duplicate simultaneous triggers, and lets the user resolve the active emergency session via `POST /api/v1/sos/cancel` (`resolveActiveSosSession`).
6. **Backend Fixes in `backend/src/controllers/sosController.js`**:
   - Removed fallback injection of hardcoded Mumbai coordinates (`18.9298, 72.8335`) when GPS coordinates are omitted (`null` stored honestly with `'Location unavailable'`).
   - Removed fallback injection of fake emergency contacts (`+91 98201 11222`, `+91 98200 88776`) when the user has zero contacts.
   - Added active-session duplicate protection (`HTTP 409`) and ownership verification on `/sos/cancel` and `/sos/location-update`.

---

## 8. Permissions and Platform Limitations

| Capability | Runtime Behavior & Permissions | Platform Limitations |
|---|---|---|
| **Fake Call Audio & Vibration** | Uses `expo-audio` with bundled `assets/audio/ringtone.wav` and `Vibration.vibrate`. | Plays offline in both Expo Go and Development Builds on Android/iOS; Web browsers do not support `Vibration` or background audio reliably. |
| **Fake Call Scheduling** | Uses `AppContext` 500ms foreground timer + `AsyncStorage` persistence + `expo-notifications` local notification fallback. | Android/iOS OS power management suspends JavaScript timers when the app is backgrounded or closed. Local notifications require notification permission (`POST_NOTIFICATIONS` on Android 13+) and require the user to tap the notification to open `/incoming-call`; automatic lock-screen full-screen takeover requires a native ConnectionService/Telecom integration outside Expo Go. |
| **Voice Recognition (`expo-speech-recognition`)** | Requires `RECORD_AUDIO` (Android) and `NSSpeechRecognitionUsageDescription` + `NSMicrophoneUsageDescription` (iOS), configured in `mobile/app.json`. | **Expo Go Limitation:** `ExpoSpeechRecognition` is a custom native module not included in the standard Expo Go binary. `voiceRecognitionService.ts` detects Expo Go cleanly without crashing and displays an explanation that a Development Build (`npx expo run:android`) is required for live microphone speech recognition. |
| **Foreground vs. Background Listening** | Explicitly tracks `listening_foreground` vs. `paused_background` vs. `unavailable` / `permission_denied`. | Continuous background wake-word listening when the app is minimized or killed is **not supported** by standard OS speech recognizers (`SpeechRecognizer` on Android / `SFSpeechRecognizer` on iOS) without a dedicated native always-on foreground audio service and commercial wake-word SDK. GuardianX pauses speech recognition on backgrounding and resumes on foreground return. |
| **SMS Dispatch (`expo-sms`)** | Opens the phone's native SMS composer with pre-filled emergency text and GPS link. | Android/iOS requires user tap in the SMS composer (silent background SMS is restricted on Expo/iOS); emulators/tablets without telephony report `SMS.isAvailableAsync() === false`. |

---

## 9. Testing Methodology

Testing was executed across three layers using the tools available in this development environment:

1. **Automated Unit & Backend API Integration Tests (`node --test`)**:
   - Executed all backend and mobile pure-logic test suites (`backend/src/tests/*.test.js`), covering 58 test cases across `authContactsSecurity.test.js`, `checkInSos.test.js`, `fakeCall.test.js`, `geminiAssistant.test.js`, `journey.test.js`, `liveShare.test.js`, `nearby.test.js`, `riskAlerts.test.js`, `riskEngine.test.js`, and `voiceSos.test.js`.
2. **Static Type-Checking, Linting & Metro Bundle Compilation**:
   - Executed `tsc --noEmit` across the entire `mobile` TypeScript project (`0` errors).
   - Executed ESLint (`eslint .`) across the entire `mobile` codebase (`0` errors, `0` warnings).
   - Executed `expo export --platform web` (`1,042` web modules / `1,071` SSR modules, `24` static routes) and `expo export --platform android --no-minify` (`1,516` modules + `ringtone.wav` compiled to Hermes bytecode).
3. **Physical Android Device Verification Status**:
   - No physical Android phone or Android SDK/ADB emulator (`adb` / `Android/Sdk`) was attached to the build machine during this session. Therefore, all live hardware checks (GPS lock, real microphone speech recognition in a Development Build, speaker ringtone loudness, physical vibration motor, cellular SMS composer, and screen-size layout inspection) are explicitly recorded as **NOT TESTED** (pending on-device run) rather than fabricated.

---

## 10. Testing Results (All 18 GuardianX Modules)

> **Status Legend:** `PASS` (verified via automated tests/bundle/API), `PARTIALLY WORKING` (verified in backend/code, incomplete or offline dependency), `FAIL` (broken behavior observed), `NOT TESTED` (requires physical Android device / unimplemented UI).

### A. Automated Verification Summary (Observed Command Outputs)
- **Node Unit & Integration Tests (`node -r ./src/tests/registerTs.cjs --test src/tests/*.test.js`)**: **58/58 PASS** (`0` failures).
- **Mobile TypeScript (`tsc --noEmit`)**: **PASS** (`0` errors).
- **Mobile ESLint (`eslint .`)**: **PASS** (`0` errors, `0` warnings).
- **Expo Web & Android Metro Bundles**: **PASS** (Web: `1,042` modules / `24` static routes; Android: `1,516` modules to `.hbc` including `assets/audio/ringtone.wav`).

### B. Full 18-Module Testing Table

| Module | Test Case | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| 1. Registration | Register new user via `POST /api/v1/auth/register` and inspect `register.tsx` | Account created (`201`), JWT token returned, validation errors shown on invalid input | `POST /api/v1/auth/register` returned `201` with JWT token in smoke test; `register.tsx` bundled cleanly; physical phone UI/GPS flow pending | PARTIALLY WORKING |
| 2. Login and logout | Login via `POST /api/v1/auth/login`, verify auth guard, and logout session cleanup | Valid credentials return `200` + token; protected routes reject missing token with `401` | `POST /api/v1/auth/login` returned `200` + JWT; unauthenticated requests rejected with `401`; phone UI & Google Sign-In dev build pending | PARTIALLY WORKING |
| 3. User profile | Fetch & update profile via `GET`/`PUT /api/v1/auth/profile` | Profile retrieved and updated (`200`), persisted in `dataStore` | `GET` and `PUT /api/v1/auth/profile` both returned `200`; `settings.tsx` bundled cleanly; physical phone one-time location edit pending | PARTIALLY WORKING |
| 4. Emergency contacts | Add, list, primary-toggle, and delete trusted contacts via `/api/v1/auth/contacts` | Contact saved (`201`), ordered with primary first, synced to `AppContext` | `POST /api/v1/auth/contacts` returned `201` with contact count `1`; `contacts.tsx` bundled cleanly; phone UI CRUD & `tel:` dialer pending | PARTIALLY WORKING |
| 5. Home map | Open Map tab (`map.tsx`) with `MapCanvas` and live GPS marker | Map renders user location, legend, and recenter control | `map.tsx` and `MapCanvas.tsx` bundled cleanly; Google Maps native rendering & GPS permission flow on physical Android phone pending | NOT TESTED |
| 6. Risk-zone display | Fetch risk zones (`GET /api/v1/risk/zones`) and score zones via `riskEngine.ts` | Zones scored by time-of-day factor and displayed as circles on map | `riskEngine.test.js` passed `12/12` tests; seeded `8` sample zones in MongoDB Atlas (`guardianx`) and verified `GET /api/v1/risk/zones` returns `200` | PASS (API/Atlas) |
| 7. Safe navigation | Search destination (`GET /map/search`), rank Safest/Fastest/Recommended routes (`POST /map/safe-route`) | Routes sampled every ~75m, ranked accurately, and launchable in Google Maps | Route-ranking and sampling logic passed in `riskEngine.test.js`; live Nominatim/OSRM network & Google Maps deep-link on phone pending | PARTIALLY WORKING |
| 8. Manual SOS | Hold 3s SOS button (`sos.tsx`) / instant SOS (`index.tsx`) via `AppContext.triggerSOS` -> `/sos/trigger` | Captures GPS, records active SOS session, opens SMS composer, allows `"I'm Safe"` resolution | Backend `/sos/trigger`, `/sos/active`, `/sos/cancel` verified (`201`/`200`); `sos.tsx` and `index.tsx` wired with `0` ESLint errors; phone GPS/SMS composer pending | PASS (API/Logic) |
| 9. Quick dial emergency numbers | Tap `112`, `1091`, `100`, `108` quick dial tiles on `(tabs)/sos.tsx` or actions in `AIChatbotFloating.tsx` | Opens phone dialer with `tel:112`, `tel:1091`, `tel:100`, or `tel:108` | Dedicated Quick Dial panel implemented on `(tabs)/sos.tsx` + `AIChatbotFloating.tsx` with `Linking.openURL` & fallback alert (`0` ESLint errors); phone dialer test pending | PASS (Code/Bundle) |
| 10. Risk-zone alerts | Proximity alert trigger within 200 m of non-sample High/Critical zone and display in `alerts.tsx` | Adds `RiskAlert` via foreground watcher with 30 min cooldown, skips sample/Low/Medium zones, lists in Alerts screen | `riskAlerts.test.js` passed `3/3` tests; foreground 200 m watcher wired in `AppContext.tsx` & `map.tsx`; `GET /api/v1/alerts` (`200`) verified; live phone GPS pending | PASS (Logic/Tests) |
| 11. Live location sharing | Start 15/30/60m session (`/live-share/start`), stream GPS updates, and stop/expire (`/live-share/stop`) | Session bound to user, `/track/:token` updated, manual stop & expiry return `410` | `liveShare.test.js` passed `6/6` tests + smoke test passed; physical phone GPS watcher & `Share.share` sheet pending | PASS |
| 12. Safety check-in timer | Start 5/10/15/30m timer, 30s warning, confirm/cancel, auto-SOS on expiry (`/sos/trigger`) | Single-trigger lock fires SOS once at expiry if unconfirmed | `checkInSos.test.js` passed `5/5` tests; physical phone foreground/background timer test pending | PASS |
| 13. Journey monitoring | Start journey (`/companion/start`), extend (`+10m`), restore state, and end journey (`/companion/complete`) | Banner displays on Home, persists across reloads, completes cleanly | `journey.test.js` passed `3/3` tests + smoke test passed; physical phone UI/GPS start-address test pending | PASS |
| 14. Gemini safety assistant | Send query to `POST /api/v1/risk/chat` from `AIChatbotFloating.tsx` | Calls Gemini API via backend `GEMINI_API_KEY`; handles 429/errors safely and surfaces fallback status honestly | `geminiService.js` & `riskController.js` wired; `geminiAssistant.test.js` passed `4/4` tests; live HTTP fallback verified; live Gemini check pending `GEMINI_API_KEY` | PARTIALLY WORKING |
| 15. Nearby police stations, hospitals and fire stations | Query/view nearby `police`, `hospital`, `fire_station` via `/api/v1/map/nearby` & `nearby-services.tsx` | Displays nearby emergency facilities sorted by distance with Directions & Call actions | `nearby.test.js` passed + `/api/v1/map/nearby` & `nearby-services.tsx` implemented and bundled; live Overpass API & phone test pending | PARTIALLY WORKING |
| 16. Group safety | View contact roster, call primary contact, or Group SMS (`(tabs)/group.tsx`) | Calls primary contact or opens SMS with real GPS coordinates to trusted contacts | `group.tsx` migrated to `useTheme()`, hardcoded prototype coordinates removed, primary-contact dial implemented (`0` ESLint errors); phone Group SMS pending | PASS (Code/Bundle) |
| 17. Fake Call | Select category/preset or custom caller, schedule (0s/10s/1m/5m), cancel, accept/decline/end call, ringtone & vibration | Backend validates & schedules (`200`); single call triggers; bundled ringtone & vibration stop immediately on answer/decline/close | `fakeCall.test.js` passed `5/5` tests; `tsc` & `eslint` passed (`0` errors); Android Metro bundle (`ringtone.wav` included) passed; physical phone audio/vibration/notification test pending | PASS |
| 18. Voice-Activated SOS | Enable Voice SOS, configure phrase, test matcher, test foreground listening, 5s grace cancel, and trigger `/sos/trigger` (`mode: 'voice'`) + resolve (`/sos/cancel`) | Phrase matched accurately with cooldown & 5s cancel guard; dispatches via `/sos/trigger` without fake contacts/coords; rejects simultaneous SOS (`409`); degrades safely in Expo Go | `voiceSos.test.js` passed `4/4` tests; `tsc` & `eslint` passed (`0` errors); Android Metro bundle passed; live microphone test on Development Build Android phone pending | PASS |
| 19. Incident reporting | Submit hazard/incident via `report-incident.tsx` -> `POST /api/v1/incidents` & view `/my-reports` | Validates description (`400` empty), stores `null` coords when omitted, enforces ownership & strips encrypted identity for regular users | `Incident` model & `/api/v1/incidents` mounted in `server.js`; `report-incident.tsx` registered & bundled; verified in `authContactsSecurity.test.js` & live HTTP (`201`/`200`) | PASS |

---

## 11. Screenshots of Implemented Features

Physical Android screenshots could not be captured in this environment because no physical Android device or Android emulator was attached. When running on a physical phone, capture and insert screenshots for:
1. **Fake Call Setup Screen (`/fake-call`)** — showing category filter chips, preset profiles, custom caller input, timing buttons, and active scheduled countdown card.
2. **Home Screen Active Banners (`/(tabs)/index`)** — showing the Scheduled Fake Call banner and Voice-Activated SOS entry row.
3. **Incoming Call Screen (`/incoming-call`)** — ringing state (initials avatar, Accept/Decline) and connected state (live timer, Mute/Speaker, Conversation Prompt, End Call).
4. **Voice-Activated SOS Screen (`/voice-sos`)** — showing Foreground Listening / Expo Go notice, microphone permission status, custom activation phrase, Test Recognition result, 5-second grace countdown banner, and Active SOS status card with **I'm Safe — Resolve SOS**.

---

## 12. Problems Encountered and Solutions

1. **Hardcoded Placeholder Phone Numbers & Coordinates in Backend Controllers**
   - *Problem:* `fakeCallController.js` contained realistic Indian mobile numbers (`+91 98200 ...`) in `PRESET_CALLERS`, and `sosController.js` injected fallback Mumbai coordinates (`18.9298, 72.8335`) and fabricated emergency contacts (`+91 98201 11222`, `+91 98200 88776`) when GPS or contacts were missing.
   - *Solution:* Removed all placeholder phone numbers from `fakeCallController.js` (replacing them with `category`, `lineLabel`, `initials`, and `avatarColor`), and updated `sosController.js` to store `null` coordinates / `'Location unavailable'` and `contactsNotified: []` honestly when real data is absent.

2. **Remote Ringtone Dependency & Audio/Vibration Cleanup Leaks**
   - *Problem:* `incoming-call.tsx` streamed a ringtone from an external Pixabay URL (failing offline) and lacked `beforeRemove` / safe-back navigation cleanup.
   - *Solution:* Generated and bundled a local offline PCM ringtone (`mobile/assets/audio/ringtone.wav`) played via `expo-audio` with `playsInSilentMode: true`, and centralized `stopRingtoneAndVibration` across Accept, Decline, End Call, 60s timeout, `beforeRemove`, and unmount cleanup.

3. **Unreliable JS `setTimeout` Scheduling & Route Path Mismatch**
   - *Problem:* `fake-call.tsx` previously fired raw `setTimeout` calls with no cancellation, duplicate-trigger protection, persistence, or background fallback, and backend routes only mounted `/api/v1/fake-call` while specifications referenced `/fake-calls/*`.
   - *Solution:* Added persistent wall-clock scheduling in `AppContext` + `AsyncStorage`, synchronous `triggeredFakeCallIdsRef` deduplication, `expo-notifications` local notification fallback, backend `/schedule` + `/cancel` endpoints, and mounted both `/api/v1/fake-call` and `/api/v1/fake-calls`.

4. **Expo Go Compatibility for Native Speech Recognition (`expo-speech-recognition`)**
   - *Problem:* Importing `expo-speech-recognition` at module top-level immediately evaluates `requireNativeModule('ExpoSpeechRecognition')`, which crashes Expo Go where custom native speech modules are absent.
   - *Solution:* Implemented `voiceRecognitionService.ts` using `Constants.executionEnvironment` and `requireOptionalNativeModule('ExpoSpeechRecognition')` before lazily requiring `expo-speech-recognition`. Expo Go remains crash-free and clearly informs users that live microphone recognition requires a Development Build (`npx expo run:android`).

5. **Node.js ESM Type-Stripping Directory Import Error During Unit Testing**
   - *Problem:* Running `node --test` on TypeScript logic files (`fakeCall.ts`, `voiceSos.ts`) failed with `ERR_UNSUPPORTED_DIR_IMPORT` for `import { ... } from '../types'`.
   - *Solution:* Switched type-only imports in `fakeCall.ts` and `voiceSos.ts` to `import type { ... } from '../types'` so Node 24's type stripper removes them cleanly, resulting in `40/40` passing tests.

---

## 13. Known Limitations & Future Scope

### Known Limitations
- **MongoDB Atlas Connected (`guardianx`):** Backend connects to MongoDB Atlas (`storageMode: "mongodb"`), persists all 10 Mongoose models across restarts, and serves `8` seeded sample risk zones on `/api/v1/risk/zones` (`verified: false` until verified against official municipal records).
- **Foreground-Only Speech Recognition:** Standard OS speech recognition (`expo-speech-recognition`) operates only while GuardianX is open in the foreground (`listening_foreground`) and pauses in the background (`paused_background`).
- **Development Build Required for Native Modules:** Live microphone speech recognition, native Google Maps tiles (`GOOGLE_MAPS_API_KEY`), and Google Sign-In (`GOOGLE_WEB_CLIENT_ID`) require an Android Development Build (`npx expo run:android`) rather than Expo Go.
- **Physical Android Device Verification Pending:** No physical Android device or ADB emulator was attached in this environment; hardware audio, vibration, GPS, and SMS composer flows remain pending on-device verification.

### Future Scope
- Integrate native Android `ConnectionService` / iOS `CallKit` for lock-screen incoming-call UI takeover during scheduled Fake Calls.
- Integrate a dedicated on-device low-power wake-word engine (e.g., Porcupine) inside a native foreground service for screen-off Voice SOS detection with battery-usage controls.
- Configure remaining external credentials (`GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`) and extend 200 m proximity alerts with an OS-level background geofencing/location task for screen-off monitoring.

