// Map layers shared by the Map screen and the Navigation screen (Android).
// Each layer is memoised: it is redrawn only when its own data changes, not on every GPS update.
import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { Circle, Marker, Polyline } from 'react-native-maps';
import { RiskZone, SafeRoute, SafeSpot } from '../../types';
import { riskColors, safeSpotStyle } from '../../constants/theme';
import { BAND_COLOR, LEVEL_TEXT } from '../../logic/riskText';
import { withAlpha } from '../../utils/color';

// Android turns a marker into a picture. If that happens before the icon font is drawn, the icon
// is missing, so markers are "live" for the first moment and then fixed (fixed = smooth map).
function useLiveAtFirst(data: unknown): boolean {
  const [settledFor, setSettledFor] = useState<unknown>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettledFor(data), 1000);
    return () => clearTimeout(timer);
  }, [data]);
  return settledFor !== data;
}

function Pin({ icon, color, border, size = 28 }: { icon: 'exclamation' | (typeof safeSpotStyle)[keyof typeof safeSpotStyle]['icon']; color: string; border: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 2, borderColor: border, justifyContent: 'center', alignItems: 'center' }}>
      <FontAwesome5 name={icon} size={size * 0.43} color={border} solid />
    </View>
  );
}

// One pin. Memoised, so moving the map draws only the pins that are new.
const SpotMarker = memo(function SpotMarker({ spot, onPress, border, size }: { spot: SafeSpot; onPress?: (spot: SafeSpot) => void; border: string; size: number }) {
  const live = useLiveAtFirst(size);
  return (
    <Marker
      coordinate={{ latitude: spot.latitude, longitude: spot.longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={live}
      zIndex={spot.type === 'police' ? 3 : 2}
      onPress={() => onPress?.(spot)}
      accessibilityLabel={`${spot.name}, ${spot.label}`}
    >
      <Pin icon={safeSpotStyle[spot.type].icon} color={safeSpotStyle[spot.type].color} border={border} size={size} />
    </Marker>
  );
});

// Police stations and hospitals, as icons. A larger `size` highlights them on a route.
export const SafeSpotLayer = memo(function SafeSpotLayer({ spots, onPress, border, size = 28 }: { spots: SafeSpot[]; onPress?: (spot: SafeSpot) => void; border: string; size?: number }) {
  return (
    <>
      {spots.map(spot => (
        <SpotMarker key={spot.id} spot={spot} onPress={onPress} border={border} size={size} />
      ))}
    </>
  );
});

// Every risk zone. Shown only when the user turns on "Show risk areas".
export const ZoneLayer = memo(function ZoneLayer({ zones, onZonePress, pinBorder }: { zones: RiskZone[]; onZonePress: (zone: RiskZone) => void; pinBorder: string }) {
  const live = useLiveAtFirst(zones);
  return (
    <>
      {zones.map(zone => (
        <Circle
          key={zone.id}
          center={zone.center}
          radius={zone.radiusMeters}
          strokeColor={riskColors[zone.riskLevel].border}
          fillColor={withAlpha(riskColors[zone.riskLevel].border, 0.2)}
          strokeWidth={2}
        />
      ))}
      {/* Circles cannot be tapped, so a small marker in the middle of each zone opens its details. */}
      {zones.map(zone => (
        <Marker
          key={`${zone.id}-pin`}
          coordinate={zone.center}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={live}
          onPress={() => onZonePress(zone)}
          accessibilityLabel={`${zone.name}, ${LEVEL_TEXT[zone.riskLevel]}`}
        >
          <Pin icon="exclamation" color={riskColors[zone.riskLevel].border} border={pinBorder} />
        </Marker>
      ))}
    </>
  );
});

// Only the Medium/High/Critical areas the route really crosses, faded so the route stands out.
export const RouteZoneLayer = memo(function RouteZoneLayer({ route }: { route: SafeRoute }) {
  return (
    <>
      {route.zonesCrossed.filter(z => z.riskLevel !== 'Low').map(zone => (
        <Circle
          key={zone.id}
          center={zone.center}
          radius={zone.radiusMeters}
          strokeColor={withAlpha(riskColors[zone.riskLevel].border, 0.35)}
          fillColor={withAlpha(riskColors[zone.riskLevel].border, 0.08)}
          strokeWidth={1}
        />
      ))}
    </>
  );
});

// The chosen route: one line per coloured segment (green / yellow / red).
// Older or offline routes have no segments, so they are drawn as one line in `fallbackColor`.
export const ColouredRoute = memo(function ColouredRoute({ route, width, fallbackColor }: { route: SafeRoute; width: number; fallbackColor: string }) {
  const segments = route.segments?.length
    ? route.segments.map(s => ({ color: BAND_COLOR[s.band], coordinates: s.coordinates }))
    : [{ color: fallbackColor, coordinates: route.coordinates }];
  return (
    <>
      {segments.map((s, i) => (
        <Polyline key={`${route.id}-${i}`} coordinates={s.coordinates} strokeColor={s.color} strokeWidth={width} zIndex={2} />
      ))}
    </>
  );
});
