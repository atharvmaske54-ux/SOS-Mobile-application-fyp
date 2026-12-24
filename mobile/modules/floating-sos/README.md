# Floating SOS bubble (Android only)

## How it works

| File | Job |
| --- | --- |
| `app.plugin.js` | Adds the permissions, service and boot receiver to AndroidManifest |
| `SosManager.kt` | `triggerSos(source)`: location, SMS to every contact, result. The only place that sends an SOS by itself |
| `FloatingSosService.kt` | Foreground service: draws the bubble, drag, "X", 3-second countdown |
| `SosCallManager.kt` | Call after SOS: chooses the number, 5-second countdown, call or dialer, log, TEST MODE |
| `SosNotifications.kt` | "Floating SOS is on" notification and the result notification |
| `FloatingSosStore.kt` | Settings, contacts and waiting SOS records (SharedPreferences) |
| `BootReceiver.kt` | Brings the bubble back after a restart |
| `FloatingSosModule.kt` | Bridge to JavaScript (`src/services/floatingSosService.ts`) |

An SOS record is saved on the phone first. If the app is running it is uploaded at once, otherwise the next time the app opens.

## Build and install the development build

Run these in the `mobile` folder. Expo Go cannot run this feature.

1. Build the APK in the cloud (free EAS plan):

   ```powershell
   npx eas-cli build --platform android --profile development
   ```

2. Open the link it prints on the phone, download the APK and install it. It replaces the installed GuardianX app; if Android refuses, uninstall the old one first.
3. Start the development server, with the phone and laptop on the same Wi-Fi:

   ```powershell
   npx expo start --dev-client
   ```

4. Open GuardianX on the phone and choose the server, or scan the QR code.

A development build needs the laptop to load its JavaScript. To test the restart and "swiped away" cases the way a real user has them, also use a `preview` build, which needs no laptop.

## Phone test checklist

Tell your test contact first: these tests send **real SMS** (normal charges) and create real SOS records. After each SOS, press "I'm Safe — Resolve SOS" on the Voice-Activated SOS screen.

| No. | Do this | Expected |
| --- | --- | --- |
| FB-01 | Settings → Floating SOS, turn the switch on | The setup screen opens and explains each permission before Android asks |
| FB-02 | Allow the three "Needed" permissions, tap "Turn on the bubble" | Red SOS bubble and the notification "GuardianX Floating SOS is on" appear |
| FB-03 | Open WhatsApp, YouTube and the home screen | Bubble stays on top; the app below still works |
| FB-04 | Drag the bubble and let go; turn it off and on | Snaps to the nearest edge; comes back at the same place |
| FB-05 | Drag it onto the ✕ | Bubble hides and the Settings switch is off |
| FB-06 | Tap the bubble, then CANCEL | 3-second countdown closes; no SMS is sent |
| FB-07 | Tap the bubble and wait | Result says "SOS sent to X of Y contacts"; test contact gets the SMS; the link opens your correct location |
| FB-08 | Open GuardianX after FB-07 | The SOS is shown as active in the app |
| FB-09 | Swipe GuardianX away from recents, then tap the bubble | Bubble is still there and the SMS is sent; the record appears when the app is opened |
| FB-10 | Lock the screen, press SOS in the notification | SMS is sent (the bubble itself is hidden on a locked screen) |
| FB-11 | Remove all contacts, tap the bubble | "Add trusted contacts in GuardianX"; nothing is sent |
| FB-12 | Airplane mode on, tap the bubble | "SOS NOT sent" with the reason; the record uploads later when online |
| FB-13 | Battery saver on, wait 15 minutes, tap the bubble | Bubble is still there and works |
| FB-14 | Switch on "Start automatically when navigation begins", turn the bubble off, start and end a trip | Bubble shows only during the trip |
| FB-15 | Restart the phone with the bubble on | With "Allow all the time" location the bubble returns; without it a notification asks you to open the app |
| FB-16 | Log out | Bubble disappears |
| FB-17 | Press the app's own SOS button | SMS goes out by itself; if SMS is not allowed, the messaging app opens as before |

## Call after SOS: phone test checklist

**Before you start:** use the *development* build (TEST MODE is on by default there). In a `preview` or `production` build TEST MODE is **off** by default, so switch it on by hand first. In Settings → After SOS, call: check that "TEST MODE" is shown, enter a teammate's number as Test helpline and save it. Never test with TEST MODE off. The SMS is still real.

| No. | Do this | Expected |
| --- | --- | --- |
| CL-01 | Open Settings → After SOS, call | "Primary trusted contact" is selected; TEST MODE is on (development build) |
| CL-02 | Enter 112, 103, 1091 or a police station number as Test helpline | Refused with a reason |
| CL-03 | Tap "Allow phone calls" | Explanation is shown first, then Android's own question |
| CL-04 | Send an SOS, press Cancel during "Calling ... in 5 seconds" | No call; the SMS was still sent; Recent calls says "cancelled" |
| CL-05 | SOS from the app's SOS button, wait | SMS first, then the test phone rings |
| CL-06 | SOS from the notification button | Same; the notification has "CANCEL CALL" |
| CL-07 | SOS from the bubble over WhatsApp | Countdown card on top of WhatsApp with a large CANCEL CALL; the test phone rings |
| CL-08 | Choose "Nearest police station", tap "Check who would be called" | Shows the station name and distance; nobody is called. Compare with a map |
| CL-09 | Choose "Emergency 112", send an SOS | Only the dialer opens, with the TEST number filled in; nothing is called until you press Call |
| CL-10 | SOS screen: tap 112, 103, 1091 and Police | "TEST MODE" is shown; the dialer opens with the test number each time |
| CL-11 | Remove the SIM, send an SOS | "Call not made: No working SIM card found"; the SMS result stays visible |
| CL-12 | Airplane mode on, send an SOS | "Call not made: Airplane mode is on" |
| CL-13 | Take away the Phone permission, send an SOS | "Phone call permission is not allowed"; the SMS is still sent |
| CL-14 | Choose "Don't call", send an SOS | Only the SMS |
| CL-15 | Lock the screen, SOS from the notification | The test phone rings |
| CL-16 | Check "Recent calls" after the tests | Each attempt with target, time and result, marked TEST |

GuardianX can say "call started", but Android does not tell apps whether somebody answered.

## Android limits

- **Android 10+**: the bubble can restart by itself after a reboot only with location "Allow all the time".
- **Android 13+**: APKs installed from outside the Play Store may need App info → ⋮ → "Allow restricted settings".
- **Lock screen**: Android hides bubbles there; use the notification button. It sends at once, without a countdown.
- **"Force stop"** in App info stops the bubble until GuardianX is opened again. No app can prevent this.
- **Xiaomi, Oppo, Vivo, Realme**: Autostart must be allowed by hand.
- **Play Store**: Google restricts SEND_SMS and background location, so publishing there would need special approval. A directly installed APK is not affected.
- **Emergency numbers**: Android never lets an app call 112 by itself; the user must press Call.
- **Xiaomi, Oppo, Vivo**: if the call does not start from the bubble, also allow "Display pop-up windows while running in the background".
