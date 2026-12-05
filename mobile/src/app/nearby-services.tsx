import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { useTheme } from '../hooks/useTheme';
import { getNearbyEmergencyServices } from '../services/nearbyServices';
import { NearbyPlace } from '../types';
import { fontSize, fontWeight, layout, radius, spacing } from '../constants/theme';
import { AppButton, StateView } from '../components/ui';

type Filter = 'all' | 'police' | 'hospital' | 'fire_station';
type PlaceItem = NearbyPlace & { address?: string; phone?: string };

const filterLabels: Record<Filter, string> = {
  all: 'All',
  police: 'Police',
  hospital: 'Hospitals',
  fire_station: 'Fire stations',
};

const itemLabels: Record<Exclude<Filter, 'all'>, string> = {
  police: 'Police Station',
  hospital: 'Hospital',
  fire_station: 'Fire Station',
};

const icons: Record<Exclude<Filter, 'all'>, string> = {
  police: 'shield-alt',
  hospital: 'hospital',
  fire_station: 'fire-extinguisher',
};

const RESEARCH_DISTANCE_M = 300;

// Straight-line distance in metres (haversine).
function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export default function NearbyServicesScreen() {
  const { colors, shadows } = useTheme();
  const { location, retry: retryLocation } = useLiveLocation();
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const latitude = location.status === 'ready' ? location.coords.latitude : null;
  const longitude = location.status === 'ready' ? location.coords.longitude : null;

  // Search point = where the last search was made. GPS updates every few metres (and jitters
  // indoors), so a new search runs only after moving 300 m; otherwise each small update would
  // restart the 5-15 s search and the list would never finish loading.
  const [searchPoint, setSearchPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (latitude === null || longitude === null) return;
    if (searchPoint && distanceMeters(searchPoint, { latitude, longitude }) < RESEARCH_DISTANCE_M) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchPoint({ latitude, longitude });
  }, [latitude, longitude, searchPoint]);

  const load = useCallback(async () => {
    if (!searchPoint) return;
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    const result = await getNearbyEmergencyServices(searchPoint.latitude, searchPoint.longitude);
    if (id !== requestId.current) return; // a newer search replaced this one
    if (result.ok) setPlaces(result.data.places as PlaceItem[]);
    else setError(result.error);
    setLoading(false);
  }, [searchPoint]);

  useEffect(() => {
    // Runs once per search point (not per GPS update), so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible = useMemo(
    () => (filter === 'all' ? places : places.filter(place => place.type === filter)),
    [filter, places]
  );

  const openMap = (place: NearbyPlace) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}`;
    Linking.openURL(url).catch(() => setError('Could not open Maps on this device.'));
  };

  const callPlace = (phone: string) => {
    Linking.openURL(`tel:${phone}`).catch(() =>
      Alert.alert('Cannot Call', 'Phone dialer is not available on this device.')
    );
  };

  const handleLocationAction = () => {
    if (location.status === 'denied') {
      void Linking.openSettings();
    } else {
      retryLocation();
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={{ padding: layout.screenPadding, paddingBottom: spacing.xxxl }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} colors={[colors.primary]} />}
      >
        <Text style={{ color: colors.textSecondary, fontSize: fontSize.small, marginBottom: spacing.md, lineHeight: 20 }}>
          Police stations, hospitals, and fire stations within 5 km of your GPS position. Listings come from OpenStreetMap and may not reflect live availability.
        </Text>

        <View style={styles.filters}>
          {(Object.keys(filterLabels) as Filter[]).map(key => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              style={[
                styles.chip,
                { backgroundColor: filter === key ? colors.primary : colors.card, borderColor: filter === key ? colors.primary : colors.border },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === key }}
            >
              <Text style={{ color: filter === key ? colors.white : colors.text, fontWeight: fontWeight.semibold, fontSize: fontSize.caption }}>
                {filterLabels[key]}
              </Text>
            </Pressable>
          ))}
        </View>

        {location.status === 'loading' ? <StateView state="loading" message="Getting your location…" /> : null}
        {location.status !== 'ready' && location.status !== 'loading' ? (
          <StateView
            state="error"
            message={location.message}
            actionLabel={location.status === 'denied' ? 'Open Settings' : 'Try again'}
            onAction={handleLocationAction}
          />
        ) : null}
        {location.status === 'ready' && loading && places.length === 0 ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
        ) : null}
        {error ? (
          <StateView state="error" message={error} actionLabel="Retry" onAction={() => void load()} />
        ) : null}
        {location.status === 'ready' && !loading && !error && visible.length === 0 ? (
          <StateView
            state="empty"
            icon="map-marker-alt"
            message="No matching emergency facilities were found within 5 km."
            actionLabel="Refresh"
            onAction={() => void load()}
          />
        ) : null}

        {visible.map(place => (
          <View key={place.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, shadows.subtle]}>
            <View style={[styles.icon, { backgroundColor: colors.primaryLight }]}>
              <FontAwesome5 name={icons[place.type]} size={17} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: fontSize.body, fontWeight: fontWeight.bold }}>{place.name}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: fontSize.caption, marginTop: 3 }}>
                {itemLabels[place.type]} · {(place.distanceMeters / 1000).toFixed(1)} km away
              </Text>
              {place.address ? (
                <Text numberOfLines={2} style={{ color: colors.textSecondary, fontSize: fontSize.caption, marginTop: 3 }}>
                  {place.address}
                </Text>
              ) : null}
              <View style={styles.actionsRow}>
                <AppButton title="Directions" icon="directions" size="medium" onPress={() => openMap(place)} style={{ alignSelf: 'flex-start' }} />
                {place.phone ? (
                  <AppButton
                    title="Call"
                    icon="phone-alt"
                    variant="soft"
                    size="medium"
                    onPress={() => callPlace(place.phone!)}
                    style={{ alignSelf: 'flex-start' }}
                  />
                ) : null}
              </View>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md },
  chip: { borderWidth: 1, borderRadius: radius.round, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, flexDirection: 'row', gap: spacing.md },
  icon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
