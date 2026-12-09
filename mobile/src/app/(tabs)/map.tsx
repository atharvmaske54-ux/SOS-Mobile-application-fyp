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
import { MapCanvas } from "../../components/map/MapCanvas";
import { RouteCard } from "../../components/map/RouteCard";
import { ZoneDetails } from "../../components/map/ZoneDetails";
import { IconButton, StateView } from "../../components/ui";
import { useLiveLocation } from "../../hooks/useLiveLocation";
import { recordProximityRiskAlerts } from "../../services/alertHistoryService";
import { getFastPosition } from "../../services/locationService";
import { useRiskZones } from "../../hooks/useRiskZones";
import { useTheme, useThemedStyles } from "../../hooks/useTheme";
import {
  getSafeRoutes,
  openInGoogleMaps,
  searchPlaces,
} from "../../services/routingService";
import { Place, RiskLevel, RiskZone, SafeRoute, TravelMode } from "../../types";
import {
  fontSize,
  fontWeight,
  layout,
  Palette,
  radius,
  riskColors,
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

export default function MapScreen() {
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const { colors } = useTheme();
  const { location, retry: retryLocation } = useLiveLocation();
  const zones = useRiskZones();
  const user = location.status === "ready" ? location.coords : null;
  const latitude = location.status === 'ready' ? location.coords.latitude : null;
  const longitude = location.status === 'ready' ? location.coords.longitude : null;
  useEffect(() => {
    if (latitude === null || longitude === null || zones.status !== 'ready') return;
    let cancelled = false;
    const zoneList = zones.zones;
    recordProximityRiskAlerts({ latitude, longitude }, zoneList).then(newAlerts => {
      if (cancelled || newAlerts.length === 0) return;
      const first = newAlerts[0];
      Alert.alert(
        `${first.riskLevel} risk area nearby`,
        `${first.zoneName} is approximately ${Math.round(first.distanceMeters)} m away. Stay alert and consider another route.`,
      );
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
  const [recenterKey, setRecenterKey] = useState(0);
  // Height of the legend row or route list at the bottom; the map moves its Google logo above it.
  const [bottomCover, setBottomCover] = useState(0);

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
    // The live watch may not have its first fix yet (common indoors). Ask the phone directly
    // (recent fix, network position, or last known) instead of failing straight away.
    const origin =
      user ??
      (location.status === "denied" || location.status === "off"
        ? null
        : await getFastPosition({ maxAgeMs: 10 * 60 * 1000, timeoutMs: 8000 }));
    if (!origin) {
      setRoutes({
        status: "error",
        error:
          location.status === "denied" || location.status === "off"
            ? "Turn on location so GuardianX knows where you are starting from."
            : "Still finding your location. Step near a window or outdoors and tap Try again.",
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

  const start = async (route: SafeRoute) => {
    const opened = await openInGoogleMaps(route, mode);
    if (!opened)
      Alert.alert(
        "Cannot open Google Maps",
        "Install or enable Google Maps to start navigation.",
      );
  };

  const routeList = routes.status === "done" ? routes.routes : [];
  const showSample = zones.zones.some((z) => z.isSample);
  const missingMapsKey =
    Platform.OS !== "web" &&
    Constants.expoConfig?.extra?.hasGoogleMapsApiKey === false;

  return (
    <View style={styles.container}>
      <MapCanvas
        user={user}
        zones={zones.zones}
        routes={routeList}
        selectedRouteId={selectedRouteId}
        destination={destination}
        onZonePress={setZoneOpen}
        onRoutePress={setSelectedRouteId}
        recenterKey={recenterKey}
        bottomPadding={bottomCover}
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
          onLayout={(e) => setBottomCover(e.nativeEvent.layout.height + spacing.md)}
        >
          <View style={styles.legend}>
            {LEVELS.map((level) => (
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
          onLayout={(e) => setBottomCover(e.nativeEvent.layout.height)}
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
