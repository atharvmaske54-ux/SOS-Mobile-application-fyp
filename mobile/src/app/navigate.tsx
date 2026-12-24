import { ComponentProps, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationMap } from '../components/map/NavigationMap';
import { AppButton, IconButton } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useRiskZones } from '../hooks/useRiskZones';
import { BAND_TEXT, proximityAlertText } from '../logic/riskText';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { fontSize, fontWeight, Palette, radius, Shadows, spacing } from '../constants/theme';
import {
  cumulativeDistances,
  formatDistance,
  formatDuration,
  formatEta,
  haversineMeters,
  routeProgress,
  stepText,
} from '../logic/navigation';
import { recordProximityRiskAlerts } from '../services/alertHistoryService';
import { startForNavigation, stopAfterNavigation } from '../services/floatingSosService';
import { clearNavigationTrip, getNavigationTrip } from '../services/navigationTrip';
import { getSafeRoutes, openInGoogleMaps } from '../services/routingService';
import { LatLng, NavStep, RouteLabel, SafeRoute } from '../types';

// ---------- Navigation rules (from the project brief) ----------
const STEP_REACHED_M = 25;    // move to the next instruction within 25 m of the turn
const OFF_ROUTE_M = 50;       // more than 50 m from the route line counts as "off route"…
const OFF_ROUTE_UPDATES = 2;  // …for 2 GPS updates in a row, then we re-route
const ARRIVED_M = 30;         // within 30 m of the destination = arrived
const WEAK_GPS_M = 50;        // a fix less accurate than 50 m is not trusted for re-routing
const REROUTE_GAP_MS = 15000; // at most one re-route attempt every 15 s

// A route plus the numbers we need on every GPS update, worked out once per route.
type ActiveRoute = {
  route: SafeRoute;
  steps: NavStep[];
  cumulative: number[];      // distance from the start to each route point
  stepAlong: number[];       // distance from the start to each turn
  totalM: number;
  secondsPerMeter: number;   // from OSRM's own time estimate, used for time left and ETA
};

function prepareRoute(route: SafeRoute): ActiveRoute {
  const cumulative = cumulativeDistances(route.coordinates);
  const steps = route.steps ?? [];
  const totalM = Math.max(1, cumulative[cumulative.length - 1] ?? 1);
  return {
    route,
    steps,
    cumulative,
    stepAlong: steps.map(s => routeProgress(s.location, route.coordinates, cumulative).alongM),
    totalM,
    secondsPerMeter: (route.durationMin * 60) / totalM,
  };
}

// After a re-route, keep the same kind of route the user chose (Safest, Fastest or Recommended).
function pickSameKind(routes: SafeRoute[], label: RouteLabel): SafeRoute {
  return routes.find(r => r.labels.includes(label)) ?? routes.find(r => r.labels.includes('Recommended')) ?? routes[0];
}

// Arrow icon for the banner.
function turnIcon(step: NavStep | undefined): ComponentProps<typeof FontAwesome5>['name'] {
  if (!step) return 'route';
  if (step.type === 'arrive') return 'flag-checkered';
  if (step.type === 'roundabout' || step.type === 'rotary') return 'sync-alt';
  if (step.modifier === 'uturn') return 'undo';
  if (step.modifier.includes('left')) return 'arrow-left';
  if (step.modifier.includes('right')) return 'arrow-right';
  return 'arrow-up';
}

// Calm line shown while walking through a yellow or red stretch. The full tip is shown only near
// the start of the stretch, because "police station 400 m ahead" is measured from there.
function stretchText(route: SafeRoute, alongM: number): string | null {
  const stretch = route.stretches?.find(s => alongM >= s.startM - 50 && alongM <= s.endM);
  if (!stretch) return null;
  const tip = alongM <= stretch.startM + 100 ? stretch.tip : 'Stay on the main road';
  return `${BAND_TEXT[stretch.band]} · ${tip}`;
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export default function NavigateScreen() {
  useKeepAwake(); // keep the screen on: Android pauses GPS for this app when the screen turns off
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { triggerSOS } = useAppContext();
  const zones = useRiskZones();

  // The trip chosen on the Map screen (route, destination, travel mode).
  const [trip] = useState(getNavigationTrip);
  const [active, setActive] = useState<ActiveRoute | null>(() => (trip ? prepareRoute(trip.route) : null));
  const [stepIndex, setStepIndex] = useState(0);
  const [user, setUser] = useState<LatLng | null>(null);
  const [heading, setHeading] = useState(0);
  const [alongM, setAlongM] = useState(0);
  const [following, setFollowing] = useState(true);
  const [muted, setMuted] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [permission, setPermission] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [gpsOff, setGpsOff] = useState(false);
  const [weakGps, setWeakGps] = useState<number | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Refs hold the latest values for the GPS callback, which is created only once.
  const activeRef = useRef(active);
  const stepRef = useRef(0);
  const announcedRef = useRef(-1);
  const mutedRef = useRef(false);
  const arrivedRef = useRef(false);
  const offRouteCount = useRef(0);
  const reroutingRef = useRef(false);
  const lastRerouteAt = useRef(0);
  const zonesRef = useRef(zones.zones);
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const routeLabel = useRef<RouteLabel>(trip?.route.labels[0] ?? 'Recommended');

  useEffect(() => {
    zonesRef.current = zones.zones;
  }, [zones.zones]);

  // ---------- Small actions ----------

  const speak = (text: string) => {
    if (mutedRef.current) return;
    Speech.stop(); // say the newest instruction, not a queue of old ones
    Speech.speak(text, { language: 'en-IN' });
  };

  // "In 300 m, turn left onto MG Road" — or just the instruction when the turn is close.
  const announce = (step: NavStep, distanceM: number) => {
    speak(distanceM > 60 ? `In ${formatDistance(distanceM)}, ${lowerFirst(stepText(step))}` : stepText(step));
  };

  const switchRoute = (route: SafeRoute) => {
    const next = prepareRoute(route);
    activeRef.current = next;
    setActive(next);
    stepRef.current = 0;
    setStepIndex(0);
    announcedRef.current = -1;
    setAlongM(0);
  };

  const stopWatching = () => {
    watcher.current?.remove();
    watcher.current = null;
  };

  const arrive = () => {
    arrivedRef.current = true;
    setArrived(true);
    stopWatching();
    speak('You have arrived at your destination.');
  };

  // Off route: ask for new routes from where the user is now, scored the same way as before.
  const reroute = async (from: LatLng) => {
    if (!trip || reroutingRef.current || Date.now() - lastRerouteAt.current < REROUTE_GAP_MS) return;
    reroutingRef.current = true;
    lastRerouteAt.current = Date.now();
    setRerouting(true);
    setNotice(null);
    speak('You are off the route. Finding a new route.');
    try {
      const result = await getSafeRoutes(from, trip.destination, trip.mode, zonesRef.current);
      if (!result.ok || result.data.length === 0) {
        // No internet or OSRM down: keep the old route on screen and say so.
        setNotice(`${result.ok ? 'No new route found.' : result.error} Keep heading to your destination, or open Google Maps from the ⋮ menu.`);
        return;
      }
      switchRoute(pickSameKind(result.data, routeLabel.current));
      speak('New route found.');
    } finally {
      reroutingRef.current = false;
      setRerouting(false);
    }
  };

  // ---------- Every GPS update (about every 10 m) ----------
  const onLocation = (loc: Location.LocationObject) => {
    const nav = activeRef.current;
    if (!trip || !nav || arrivedRef.current) return;
    const point = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
    const accuracy = loc.coords.accuracy ?? 0;
    setUser(point);
    setWeakGps(accuracy > WEAK_GPS_M ? Math.round(accuracy) : null);
    // GPS only knows the direction of travel while moving; keep the last one when standing still.
    if (loc.coords.heading != null && loc.coords.heading >= 0 && (loc.coords.speed ?? 0) > 0.5) setHeading(loc.coords.heading);

    // 1. Arrived? (route end is on the road; the searched place may be a little off the road)
    const end = nav.route.coordinates[nav.route.coordinates.length - 1] ?? trip.destination;
    if (Math.min(haversineMeters(point, end), haversineMeters(point, trip.destination)) <= ARRIVED_M) {
      arrive();
      return;
    }

    // 2. Where are we on the route, and are we off it?
    const progress = routeProgress(point, nav.route.coordinates, nav.cumulative);
    setAlongM(progress.alongM);
    const trusted = accuracy <= WEAK_GPS_M;
    offRouteCount.current = trusted && progress.offRouteM > OFF_ROUTE_M ? offRouteCount.current + 1 : 0;
    if (offRouteCount.current >= OFF_ROUTE_UPDATES) {
      offRouteCount.current = 0;
      void reroute(point);
      return;
    }

    // 3. Next instruction: skip every turn we are within 25 m of, or have already passed on the route.
    let i = stepRef.current;
    const last = nav.steps.length - 1;
    while (
      i < last &&
      (haversineMeters(point, nav.steps[i].location) <= STEP_REACHED_M ||
        (progress.offRouteM <= OFF_ROUTE_M && progress.alongM > nav.stepAlong[i] + STEP_REACHED_M))
    ) {
      i++;
    }
    if (i !== stepRef.current) {
      stepRef.current = i;
      setStepIndex(i);
    }
    const step = nav.steps[i];
    if (step && announcedRef.current !== i) {
      announcedRef.current = i;
      announce(step, haversineMeters(point, step.location));
    }

    // 4. Risk alert within 200 m of a High/Critical zone (same logic and 30-min cooldown as the Map screen).
    recordProximityRiskAlerts(point, zonesRef.current)
      .then(alerts => {
        const first = alerts[0];
        if (!first) return;
        const text = proximityAlertText(first);
        speak(`${text.title}. Stay on the main road.`);
        if (AppState.currentState === 'active') {
          Alert.alert(text.title, text.message);
        }
      })
      .catch(() => {
        // An alert-history failure must never stop navigation.
      });
  };

  // The GPS callback below is created once, so it calls the newest onLocation through this ref.
  const onLocationRef = useRef(onLocation);
  useEffect(() => {
    onLocationRef.current = onLocation;
  });

  // ---------- Start GPS tracking ----------
  useEffect(() => {
    if (!trip) return;
    let cancelled = false;
    (async () => {
      let perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (!perm.granted) {
        setPermission('denied');
        return;
      }
      setPermission('granted');
      // High accuracy, a new position every 10 m of movement.
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 2000 },
        loc => onLocationRef.current(loc),
      );
      if (cancelled) sub.remove();
      else watcher.current = sub;
    })().catch(() => {
      if (!cancelled) setNotice('Could not start GPS tracking. Check that Location is on, then start navigation again.');
    });
    return () => {
      cancelled = true;
      watcher.current?.remove();
      watcher.current = null;
      Speech.stop();
    };
  }, [trip]);

  const bubbleColor = colors.danger;
  // Optional Floating SOS bubble for the length of the trip (Settings → Floating SOS).
  useEffect(() => {
    if (permission !== 'granted') return;
    startForNavigation(bubbleColor);
    return stopAfterNavigation;
  }, [permission, bubbleColor]);

  // GPS switched off? Checked every 10 s. (We do not treat "no update" as lost GPS, because the
  // phone sends no update while you stand still — updates come every 10 m of movement.)
  useEffect(() => {
    if (permission !== 'granted' || arrived) return;
    const check = () => Location.hasServicesEnabledAsync().then(on => setGpsOff(!on)).catch(() => {});
    check();
    const id = setInterval(check, 10000);
    return () => clearInterval(id);
  }, [permission, arrived]);

  // ---------- Buttons ----------

  const finish = () => {
    stopWatching();
    Speech.stop();
    clearNavigationTrip();
    router.back();
  };

  const confirmEnd = () =>
    Alert.alert('End navigation?', 'You can start again from the Map tab.', [
      { text: 'Keep going', style: 'cancel' },
      { text: 'End', style: 'destructive', onPress: finish },
    ]);

  const toggleMute = () => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    if (mutedRef.current) Speech.stop();
  };

  // Google Maps is only an optional extra, kept in this menu.
  const openMenu = () => {
    if (!trip || !active) return;
    Alert.alert('More options', undefined, [
      {
        text: 'Open in Google Maps',
        onPress: async () => {
          if (!(await openInGoogleMaps(active.route, trip.mode))) {
            Alert.alert('Cannot open Google Maps', 'Install or enable Google Maps to use it.');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const sosHint = () => Alert.alert('Emergency SOS', 'Press and hold the SOS button for 1.5 seconds to alert your trusted contacts.');

  // ---------- Screens for "no trip" and "permission denied" ----------

  if (!trip || !active) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.centerTitle}>No route selected</Text>
        <Text style={styles.centerText}>Choose a destination and a route on the Map tab, then tap Start.</Text>
        <AppButton title="Back to Map" onPress={() => router.back()} />
      </View>
    );
  }

  if (permission === 'denied') {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <FontAwesome5 name="map-marker-alt" size={40} color={colors.danger} />
        <Text style={styles.centerTitle}>Location permission is off</Text>
        <Text style={styles.centerText}>GuardianX needs your location to guide you turn by turn. Allow location in Settings, then start again.</Text>
        <AppButton title="Open Settings" icon="cog" onPress={() => void Linking.openSettings()} style={{ marginBottom: spacing.sm }} />
        <AppButton title="Back to Map" variant="secondary" onPress={finish} />
      </View>
    );
  }

  // ---------- Numbers shown on screen ----------
  const step = active.steps[stepIndex];
  const toStepM = user && step ? haversineMeters(user, step.location) : null;
  const remainingM = Math.max(0, active.totalM - alongM);
  const remainingMin = (remainingM * active.secondsPerMeter) / 60;

  // One status line under the banner; the most important problem wins.
  const status = rerouting
    ? 'You are off the route. Finding a new route…'
    : gpsOff
      ? 'Location (GPS) is turned off. Turn it on to keep navigating.'
      : permission === 'checking' || !user
        ? 'Getting your location…'
        : weakGps
          ? `Weak GPS signal (±${weakGps} m). Your position may be off.`
          : notice ?? (arrived ? null : stretchText(active.route, alongM));

  return (
    <View style={styles.container}>
      <NavigationMap
        route={active.route}
        destination={trip.destination}
        user={user}
        heading={heading}
        following={following}
        onUserPan={() => setFollowing(false)}
      />

      {/* Top banner: next instruction and how far away it is */}
      <View style={[styles.banner, { top: insets.top + spacing.sm }]}>
        <View style={styles.turnIcon}>
          <FontAwesome5 name={turnIcon(step)} size={24} color={colors.white} />
        </View>
        <View style={styles.bannerTextWrap}>
          <Text style={styles.bannerDistance}>{toStepM !== null ? formatDistance(toStepM) : '—'}</Text>
          <Text style={styles.bannerText} numberOfLines={2}>
            {step ? stepText(step) : `Follow the highlighted route to ${trip.destination.name}`}
          </Text>
        </View>
        <IconButton icon={muted ? 'volume-mute' : 'volume-up'} onPress={toggleMute} color={colors.primary} accessibilityLabel={muted ? 'Turn voice on' : 'Mute voice'} />
        <IconButton icon="ellipsis-v" onPress={openMenu} color={colors.primary} accessibilityLabel="More options" />
      </View>

      {status ? (
        <Pressable style={[styles.status, { top: insets.top + 112 }]} onPress={() => setNotice(null)} accessibilityRole="text">
          <FontAwesome5 name="exclamation-circle" size={14} color={colors.medium} />
          <Text style={styles.statusText}>{status}</Text>
        </Pressable>
      ) : null}

      {/* Floating buttons: re-centre (only after the user moved the map) and SOS (always) */}
      <View style={[styles.floating, { bottom: insets.bottom + 120 }]}>
        {!following ? (
          <Pressable style={styles.recenter} onPress={() => setFollowing(true)} accessibilityRole="button" accessibilityLabel="Re-centre on my position">
            <FontAwesome5 name="location-arrow" size={14} color={colors.primary} />
            <Text style={styles.recenterText}>Re-centre</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={styles.sos}
          onPress={sosHint}
          onLongPress={() => void triggerSOS()}
          delayLongPress={1500}
          accessibilityRole="button"
          accessibilityLabel="Emergency SOS. Press and hold to send."
        >
          <Text style={styles.sosText}>SOS</Text>
        </Pressable>
      </View>

      {/* Bottom bar: time left, distance left, ETA, End — or the arrival card */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.md }]}>
        {arrived ? (
          <View style={styles.arrivedWrap}>
            <FontAwesome5 name="flag-checkered" size={22} color={colors.primary} />
            <View style={styles.flex}>
              <Text style={styles.bigText}>You have arrived</Text>
              <Text style={styles.subText} numberOfLines={1}>{trip.destination.name}</Text>
            </View>
            <AppButton title="Done" size="medium" onPress={finish} />
          </View>
        ) : (
          <>
            <View style={styles.flex}>
              <Text style={styles.bigText}>{formatDuration(remainingMin)}</Text>
              <Text style={styles.subText}>
                {formatDistance(remainingM)} · ETA {formatEta(remainingMin)}
              </Text>
            </View>
            <AppButton title="End" icon="times" variant="danger" size="medium" onPress={confirmEnd} />
          </>
        )}
      </View>
    </View>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    flex: { flex: 1 },
    center: { flex: 1, backgroundColor: c.background, justifyContent: 'center', alignItems: 'stretch', padding: spacing.xl, gap: spacing.sm },
    centerTitle: { fontSize: fontSize.title, fontWeight: fontWeight.bold, color: c.text, textAlign: 'center' },
    centerText: { fontSize: fontSize.body, color: c.textSecondary, textAlign: 'center', marginBottom: spacing.md },
    banner: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      borderRadius: radius.lg,
      padding: spacing.sm,
      gap: spacing.sm,
      ...s.subtle,
    },
    turnIcon: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: c.primary, justifyContent: 'center', alignItems: 'center' },
    bannerTextWrap: { flex: 1 },
    bannerDistance: { fontSize: fontSize.title, fontWeight: fontWeight.heavy, color: c.text },
    bannerText: { fontSize: fontSize.body, color: c.text },
    status: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: c.card,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderLeftWidth: 4,
      borderLeftColor: c.medium,
      ...s.subtle,
    },
    statusText: { flex: 1, fontSize: fontSize.small, color: c.text },
    floating: { position: 'absolute', right: spacing.md, alignItems: 'flex-end', gap: spacing.sm },
    recenter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: c.card,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      ...s.subtle,
    },
    recenterText: { fontSize: fontSize.small, fontWeight: fontWeight.bold, color: c.primary },
    sos: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: c.danger,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 3,
      borderColor: c.white,
      ...s.dangerGlow,
    },
    sosText: { color: c.white, fontWeight: fontWeight.heavy, fontSize: fontSize.body, letterSpacing: 1 },
    bottomBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: c.card,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      ...s.subtle,
    },
    arrivedWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    bigText: { fontSize: fontSize.title, fontWeight: fontWeight.heavy, color: c.text },
    subText: { fontSize: fontSize.small, color: c.textSecondary, marginTop: 2 },
  });
