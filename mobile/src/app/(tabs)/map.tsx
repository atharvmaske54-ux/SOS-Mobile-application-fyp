import { useState, useEffect } from "react";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { FontAwesome5 } from "@expo/vector-icons";
import * as Location from "expo-location";
import { MapCanvas } from "../../components/map/MapCanvas";
import { RouteCard } from "../../components/map/RouteCard";
import { SpotDetails } from "../../components/map/SpotDetails";
import { ZoneDetails } from "../../components/map/ZoneDetails";
import { IconButton, StateView } from "../../components/ui";
import { useLiveLocation } from "../../hooks/useLiveLocation";
import { recordProximityRiskAlerts } from "../../services/alertHistoryService";
import { getFastPosition } from "../../services/locationService";
import { useRiskZones } from "../../hooks/useRiskZones";
import { useSafeSpots } from "../../hooks/useSafeSpots";
import { haversineMeters } from "../../logic/navigation";
import { proximityAlertText } from "../../logic/riskText";
import { useTheme, useThemedStyles } from "../../hooks/useTheme";
import { setNavigationTrip } from "../../services/navigationTrip";
import { wakeServer } from "../../services/api";
import { getSafeRoutes, searchPlaces } from "../../services/routingService";
import { Place, RiskLevel, RiskZone, SafeRoute, SafeSpot, TravelMode } from "../../types";
import {
  fontSize,
  fontWeight,
  layout,
  Palette,
  radius,
  riskColors,
  safeSpotStyle,
  Shadows,
  spacing,
} from "../../constants/theme";

type Search =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; places: Place[] }
  | { status: "error"; error: string };
type Routes =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; routes: SafeRoute[] }
  | { status: "error"; error: string };

const LEVELS: RiskLevel[] = ["Low", "Medium", "High", "Critical"];
// Live check of the two different location problems, each with its own clear message.
// Returns null when location can be used. (Asks for permission if Android still allows asking.)
async function checkLocationNow(): Promise<string | null> {
  let perm = await Location.getForegroundPermissionsAsync().catch(() => null);
  if (perm && !perm.granted && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (!perm?.granted) {
    return "GuardianX is not allowed to use location. Open phone Settings → Apps → GuardianX → Permissions → Location → Allow.";
  }
  if (!(await Location.hasServicesEnabledAsync().catch(() => false))) {
    return "Your phone's Location is switched off. Turn it on from the quick-settings panel, then tap Try again.";
  }
  return null;
}

// One shared empty list, so the memoised map layers are not redrawn for a "new" empty array.
const NO_ROUTES: SafeRoute[] = [];

export default function MapScreen() {
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const { colors } = useTheme();
  const { location, retry: retryLocation } = useLiveLocation();
  const zones = useRiskZones();
  const user = location.status === "ready" ? location.coords : null;
  const safeSpots = useSafeSpots(user);
  const latitude = location.status === 'ready' ? location.coords.latitude : null;
  const longitude = location.status === 'ready' ? location.coords.longitude : null;
  useEffect(() => {
    if (latitude === null || longitude === null || zones.status !== 'ready') return;
    let cancelled = false;
    const zoneList = zones.zones;
    recordProximityRiskAlerts({ latitude, longitude }, zoneList).then(newAlerts => {
      if (cancelled || newAlerts.length === 0) return;
      const first = newAlerts[0];
      const text = proximityAlertText(first);
      Alert.alert(text.title, text.message);
    }).catch(() => {
      // A local alert-history failure must never interrupt map or SOS functionality.
    });
    return () => { cancelled = true; };
  }, [latitude, longitude, zones.status, zones.zones]);

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ status: "idle" });
  const [mode, setMode] = useState<TravelMode>("walking");
  const [destination, setDestination] = useState<Place | null>(null);
  const [routes, setRoutes] = useState<Routes>({ status: "idle" });
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [zoneOpen, setZoneOpen] = useState<RiskZone | null>(null);
  const [spotOpen, setSpotOpen] = useState<SafeSpot | null>(null);
  // Off by default: the map opens calm, with Safe Spots only.
  const [showRiskAreas, setShowRiskAreas] = useState(false);
  const [recenterKey, setRecenterKey] = useState(0);

  // Wake the free server now, so routes come back quickly when the user searches.
  useEffect(() => {
    wakeServer();
  }, []);

  const runSearch = async () => {
    Keyboard.dismiss();
    setSearch({ status: "loading" });
    const result = await searchPlaces(query, user ?? undefined);
    setSearch(
      result.ok
        ? { status: "done", places: result.data }
        : { status: "error", error: result.error },
    );
  };

  // Routes always start from the user's live position.
  const planRoutes = async (place: Place, travelMode: TravelMode) => {
    setRoutes({ status: "loading" });
    // Check location again right now instead of trusting what the Map saw when it opened:
    // the user may have turned Location on (or allowed it) since then.
    let origin = user;
    if (!origin) {
      const problem = await checkLocationNow();
      if (problem) return setRoutes({ status: "error", error: problem });
      // Recent fix, network position, or last known: no long wait for satellites indoors.
      origin = await getFastPosition({ maxAgeMs: 10 * 60 * 1000, timeoutMs: 10000 });
      if (location.status !== "ready") retryLocation(); // restart the live blue-dot tracking too
    }
    if (!origin) {
      setRoutes({
        status: "error",
        error: "Still finding your location. Step near a window or outdoors and tap Try again.",
      });
      return;
    }
    const result = await getSafeRoutes(origin, place, travelMode, zones.zones);
    if (!result.ok) return setRoutes({ status: "error", error: result.error });
    setRoutes({ status: "done", routes: result.data });
    // Pre-select the Recommended route.
    setSelectedRouteId(
      result.data.find((r) => r.labels.includes("Recommended"))?.id ??
        result.data[0]?.id ??
        null,
    );
  };

  const chooseDestination = (place: Place) => {
    setDestination(place);
    setQuery(place.name);
    setSearch({ status: "idle" });
    planRoutes(place, mode);
  };

  // "Route here" on a Safe Spot: the same flow as choosing a search result.
  const routeToSpot = (spot: SafeSpot) => {
    setSpotOpen(null);
    chooseDestination({ id: spot.id, name: spot.name, address: spot.label, latitude: spot.latitude, longitude: spot.longitude });
  };

  const changeMode = (next: TravelMode) => {
    setMode(next);
    if (destination) planRoutes(destination, next);
  };

  const clearTrip = () => {
    setDestination(null);
    setRoutes({ status: "idle" });
    setSelectedRouteId(null);
    setQuery("");
    setSearch({ status: "idle" });
  };

  // Opens in-app turn-by-turn navigation for the chosen route.
  // (Google Maps is still available from the ⋮ menu on the Navigation screen.)
  const start = (route: SafeRoute) => {
    if (!destination) return;
    setNavigationTrip({ route, destination, mode });
    router.push("/navigate");
  };

  const routeList = routes.status === "done" ? routes.routes : NO_ROUTES;
  const showSample = zones.zones.some((z) => z.isSample);
  const missingMapsKey =
    Platform.OS !== "web" &&
    Constants.expoConfig?.extra?.hasGoogleMapsApiKey === false;

  return (
    <View style={styles.container}>
      <MapCanvas
        user={user}
        zones={zones.zones}
        showRiskAreas={showRiskAreas}
        spots={safeSpots.spots}
        routes={routeList}
        selectedRouteId={selectedRouteId}
        destination={destination}
        onZonePress={setZoneOpen}
        onSpotPress={setSpotOpen}
        onRoutePress={setSelectedRouteId}
        recenterKey={recenterKey}
      />

      {/* Search + travel mode */}
      <View style={styles.topArea} pointerEvents="box-none">
        <View style={styles.searchBar}>
          <FontAwesome5
            name="search"
            size={16}
            color={colors.textSecondary}
            style={{ marginRight: spacing.sm }}
          />
          <TextInput
            style={styles.searchInput}
            placeholder="Search destination or address..."
            placeholderTextColor={colors.textSecondary}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={runSearch}
            returnKeyType="search"
            accessibilityLabel="Search destination"
          />
          {query ? (
            <IconButton
              icon="times"
              color={colors.textSecondary}
              onPress={clearTrip}
              accessibilityLabel="Clear search"
            />
          ) : null}
          <IconButton
            icon="arrow-right"
            onPress={runSearch}
            accessibilityLabel="Search"
          />
        </View>

        <View style={styles.modeRow}>
          {(["walking", "driving"] as TravelMode[]).map((m) => (
            <Pressable
              key={m}
              onPress={() => changeMode(m)}
              style={[styles.modeChip, mode === m && styles.modeChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m }}
            >
              <FontAwesome5
                name={m === "walking" ? "walking" : "car"}
                size={12}
                color={mode === m ? colors.white : colors.primary}
              />
              <Text
                style={[styles.modeText, mode === m && { color: colors.white }]}
              >
                {m === "walking" ? "Walk" : "Drive"}
              </Text>
            </Pressable>
          ))}
          {routes.status === "idle" ? (
            <Pressable
              onPress={() => setShowRiskAreas((on) => !on)}
              style={[styles.modeChip, showRiskAreas && styles.modeChipActive]}
              accessibilityRole="switch"
              accessibilityState={{ checked: showRiskAreas }}
            >
              <FontAwesome5
                name={showRiskAreas ? "eye" : "eye-slash"}
                size={12}
                color={showRiskAreas ? colors.white : colors.primary}
              />
              <Text style={[styles.modeText, showRiskAreas && { color: colors.white }]}>
                Show risk areas
              </Text>
            </Pressable>
          ) : null}
          {showSample ? (
            <View
              style={[styles.modeChip, { backgroundColor: colors.mediumLight }]}
            >
              <Text style={[styles.modeText, { color: colors.medium }]}>
                Sample data
              </Text>
            </View>
          ) : null}
        </View>

        {/* Search results */}
        {search.status !== "idle" ? (
          <View style={styles.results}>
            {search.status === "loading" ? (
              <ActivityIndicator
                color={colors.primary}
                style={{ padding: spacing.md }}
              />
            ) : null}
            {search.status === "error" ? (
              <Text style={styles.resultMessage}>{search.error}</Text>
            ) : null}
            {search.status === "done" && search.places.length === 0 ? (
              <Text style={styles.resultMessage}>
                No places found. Try a different name.
              </Text>
            ) : null}
            {search.status === "done"
              ? search.places.map((place) => (
                  <Pressable
                    key={place.id}
                    onPress={() => chooseDestination(place)}
                    style={styles.resultRow}
                    accessibilityRole="button"
                  >
                    <FontAwesome5
                      name="map-marker-alt"
                      size={14}
                      color={colors.primary}
                      style={{ marginRight: spacing.sm }}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.resultName} numberOfLines={1}>
                        {place.name}
                      </Text>
                      <Text style={styles.resultAddress} numberOfLines={1}>
                        {place.address}
                      </Text>
                    </View>
                  </Pressable>
                ))
              : null}
          </View>
        ) : null}

        {/* Problems that stop the map from being useful, each with a fix */}
        {location.status !== "ready" && location.status !== "loading" ? (
          <Pressable
            style={styles.banner}
            onPress={() =>
              location.status === "error"
                ? retryLocation()
                : Linking.openSettings()
            }
            accessibilityRole="button"
          >
            <FontAwesome5
              name="location-arrow"
              size={12}
              color={colors.danger}
            />
            <Text style={styles.bannerText}>{location.message}</Text>
          </Pressable>
        ) : null}
        {missingMapsKey ? (
          <View style={styles.banner}>
            <FontAwesome5 name="key" size={12} color={colors.medium} />
            <Text style={styles.bannerText}>
              Google Maps API key not set (GOOGLE_MAPS_API_KEY). Map tiles may
              be blank on Android builds until configured.
            </Text>
          </View>
        ) : null}
        {safeSpots.error ? (
          <Pressable style={styles.banner} onPress={safeSpots.retry} accessibilityRole="button">
            <FontAwesome5 name="wifi" size={12} color={colors.medium} />
            <Text style={styles.bannerText}>Safe spots could not be loaded. Tap to retry.</Text>
          </Pressable>
        ) : null}
        {zones.status === "error" ? (
          <Pressable
            style={styles.banner}
            onPress={zones.retry}
            accessibilityRole="button"
          >
            <FontAwesome5
              name="exclamation-triangle"
              size={12}
              color={colors.danger}
            />
            <Text style={styles.bannerText}>
              {zones.error || "Risk zones could not be loaded."} Tap to retry.
            </Text>
          </Pressable>
        ) : null}
        {zones.status === "ready" && zones.stale ? (
          <Pressable
            style={styles.banner}
            onPress={zones.retry}
            accessibilityRole="button"
          >
            <FontAwesome5 name="wifi" size={12} color={colors.medium} />
            <Text style={styles.bannerText}>
              Offline: showing saved risk zones. Tap to refresh.
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Legend + recenter (hidden while the route list covers the bottom of the map) */}
      {routes.status === "idle" ? (
        <View
          style={styles.floatingRow}
          pointerEvents="box-none"
        >
          <View style={styles.legend}>
            {(Object.keys(safeSpotStyle) as SafeSpot["type"][]).map((type) => (
              <View key={type} style={styles.legendItem}>
                <View style={[styles.legendIcon, { backgroundColor: safeSpotStyle[type].color }]}>
                  <FontAwesome5 name={safeSpotStyle[type].icon} size={8} color={colors.white} solid />
                </View>
                <Text style={styles.legendText}>{safeSpotStyle[type].label}</Text>
              </View>
            ))}
            {showRiskAreas && LEVELS.map((level) => (
              <View key={level} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: riskColors[level].border },
                  ]}
                />
                <Text style={styles.legendText}>{level}</Text>
              </View>
            ))}
          </View>
          {user ? (
            <View style={styles.recenter}>
              <IconButton
                icon="crosshairs"
                onPress={() => setRecenterKey((k) => k + 1)}
                accessibilityLabel="Show my location"
                variant="bordered"
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Route options */}
      {routes.status !== "idle" ? (
        <View
          style={styles.sheet}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              {destination ? `Routes to ${destination.name}` : "Routes"}
            </Text>
            <IconButton
              icon="times"
              color={colors.textSecondary}
              onPress={clearTrip}
              accessibilityLabel="Close routes"
            />
          </View>
          {routes.status === "loading" ? (
            <StateView state="loading" message="Finding the safest routes…" />
          ) : null}
          {routes.status === "error" ? (
            <StateView
              state="error"
              message={routes.error}
              actionLabel="Try again"
              onAction={() => destination && planRoutes(destination, mode)}
            />
          ) : null}
          {routes.status === "done" ? (
            <ScrollView
              style={{ maxHeight: 340 }}
              contentContainerStyle={{ paddingBottom: spacing.sm }}
            >
              {routes.routes.map((route) => (
                <RouteCard
                  key={route.id}
                  route={route}
                  selected={route.id === selectedRouteId}
                  onSelect={() => setSelectedRouteId(route.id)}
                  onStart={() => start(route)}
                />
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}

      <SpotDetails
        spot={spotOpen}
        distanceM={spotOpen && user ? haversineMeters(user, spotOpen) : null}
        onRoute={routeToSpot}
        onClose={() => setSpotOpen(null)}
      />
      <ZoneDetails zone={zoneOpen} onClose={() => setZoneOpen(null)} />
    </View>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    topArea: {
      position: "absolute",
      top: spacing.sm,
      left: layout.screenPadding,
      right: layout.screenPadding,
    },
    searchBar: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.card,
      borderRadius: radius.lg,
      paddingLeft: spacing.md,
      minHeight: 52,
      ...s.card,
    },
    searchInput: {
      flex: 1,
      fontSize: fontSize.body,
      color: c.text,
      paddingVertical: spacing.sm,
    },
    modeRow: {
      flexDirection: "row",
      gap: spacing.xs,
      marginTop: spacing.xs,
      flexWrap: "wrap",
    },
    modeChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.card,
      paddingHorizontal: spacing.sm,
      minHeight: 36,
      borderRadius: radius.round,
      ...s.subtle,
    },
    modeChipActive: { backgroundColor: c.primary },
    modeText: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.primary,
    },
    results: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      marginTop: spacing.xs,
      overflow: "hidden",
      ...s.card,
    },
    resultRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: spacing.md,
      minHeight: 56,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    resultName: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
    resultAddress: { fontSize: fontSize.caption, color: c.textSecondary },
    resultMessage: {
      padding: spacing.md,
      color: c.textSecondary,
      fontSize: fontSize.small,
    },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      backgroundColor: c.card,
      borderRadius: radius.md,
      padding: spacing.sm,
      marginTop: spacing.xs,
      minHeight: layout.minTouch,
      ...s.subtle,
    },
    bannerText: { flex: 1, color: c.text, fontSize: fontSize.small },
    floatingRow: {
      position: "absolute",
      bottom: spacing.md,
      left: layout.screenPadding,
      right: layout.screenPadding,
      flexDirection: "row",
      alignItems: "flex-end",
      justifyContent: "space-between",
    },
    legend: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.xs,
      backgroundColor: c.card,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      maxWidth: "75%",
      ...s.subtle,
    },
    legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
    legendIcon: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    legendDot: { width: 10, height: 10, borderRadius: 5 },
    legendText: { fontSize: fontSize.caption, color: c.text },
    recenter: { ...s.subtle, borderRadius: radius.round },
    sheet: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: c.background,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.xs,
      ...s.card,
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    sheetTitle: {
      flex: 1,
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
  });
