import { memo, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { LatLng, RiskZone, SafeRoute } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { riskColors } from '../../constants/theme';
import { withAlpha } from '../../utils/color';

export type MapCanvasProps = {
  user: LatLng | null;
  zones: RiskZone[];
  routes: SafeRoute[];
  selectedRouteId: string | null;
  destination: LatLng | null;
  onZonePress: (zone: RiskZone) => void;
  onRoutePress: (id: string) => void;
  // Increase this number to move the camera back to the user.
  recenterKey: number;
};

const MUMBAI = { latitude: 19.076, longitude: 72.8777, latitudeDelta: 0.15, longitudeDelta: 0.15 };
const EDGE = { top: 160, right: 40, bottom: 320, left: 40 };

// The 99 zone circles and their tap pins, in their own memoised layer.
// Before, every GPS update (about every 10 m) rebuilt all ~200 map objects, which made the
// Map tab lag. Now they are redrawn only when the zones themselves change.
const ZoneLayer = memo(function ZoneLayer({ zones, onZonePress, pinBorder }: { zones: RiskZone[]; onZonePress: (zone: RiskZone) => void; pinBorder: string }) {
  return (
    <>
      {zones.map(zone => (
        <Circle
          key={zone.id}
          center={zone.center}
          radius={zone.radiusMeters}
          strokeColor={riskColors[zone.riskLevel].border}
          fillColor={withAlpha(riskColors[zone.riskLevel].border, 0.25)}
          strokeWidth={2}
        />
      ))}
      {/* Circles cannot be tapped, so a small marker in the middle of each zone opens its details. */}
      {zones.map(zone => (
        <Marker
          key={`${zone.id}-pin`}
          coordinate={zone.center}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={false}
          onPress={() => onZonePress(zone)}
          accessibilityLabel={`${zone.name}, ${zone.riskLevel} risk`}
        >
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: riskColors[zone.riskLevel].border, borderWidth: 2, borderColor: pinBorder, justifyContent: 'center', alignItems: 'center' }}>
            <FontAwesome5 name="exclamation" size={12} color={pinBorder} />
          </View>
        </Marker>
      ))}
    </>
  );
});

// Route lines, also redrawn only when the routes or the selected route change.
const RouteLayer = memo(function RouteLayer({ routes, selectedRouteId, onRoutePress, selectedColor, otherColor }: { routes: SafeRoute[]; selectedRouteId: string | null; onRoutePress: (id: string) => void; selectedColor: string; otherColor: string }) {
  // Draw the selected route last so it sits on top of the others.
  const ordered = [...routes].sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId));
  return (
    <>
      {ordered.map(route => {
        const selected = route.id === selectedRouteId;
        return (
          <Polyline
            key={route.id}
            coordinates={route.coordinates}
            strokeColor={selected ? selectedColor : otherColor}
            strokeWidth={selected ? 6 : 4}
            zIndex={selected ? 2 : 1}
            tappable
            onPress={() => onRoutePress(route.id)}
          />
        );
      })}
    </>
  );
});

// Google map with the risk zones as coloured circles and the route options as lines.
// (MapCanvas.web.tsx is used instead on the web, where react-native-maps is not available.)
export const MapCanvas = memo(function MapCanvas({ user, zones, routes, selectedRouteId, destination, onZonePress, onRoutePress, recenterKey }: MapCanvasProps) {
  const { colors } = useTheme();
  const map = useRef<MapView>(null);

  // Show the whole trip when routes arrive; otherwise follow the user.
  useEffect(() => {
    const all = routes.flatMap(r => r.coordinates);
    if (all.length) map.current?.fitToCoordinates(all, { edgePadding: EDGE, animated: true });
  }, [routes]);

  useEffect(() => {
    if (user) map.current?.animateToRegion({ ...user, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 600);
    // Only on first fix and when the recenter button is pressed, not on every GPS update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey, user === null]);

  return (
    <MapView
      ref={map}
      provider={PROVIDER_GOOGLE}
      style={StyleSheet.absoluteFill}
      initialRegion={user ? { ...user, latitudeDelta: 0.03, longitudeDelta: 0.03 } : MUMBAI}
      showsUserLocation
      showsMyLocationButton={false}
      toolbarEnabled={false}
    >
      <ZoneLayer zones={zones} onZonePress={onZonePress} pinBorder={colors.white} />
      <RouteLayer routes={routes} selectedRouteId={selectedRouteId} onRoutePress={onRoutePress} selectedColor={colors.primary} otherColor={withAlpha(colors.textSecondary, 0.7)} />
      {destination ? <Marker coordinate={destination} pinColor={colors.primary} /> : null}
    </MapView>
  );
});
