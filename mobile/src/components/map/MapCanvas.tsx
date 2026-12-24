import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { LatLng, RiskZone, SafeRoute, SafeSpot } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { withAlpha } from '../../utils/color';
import { MapRegion, smallPinsAt, visibleSpots } from '../../logic/visibleSpots';
import { ColouredRoute, RouteZoneLayer, SafeSpotLayer, ZoneLayer } from './layers';

export type MapCanvasProps = {
  user: LatLng | null;
  zones: RiskZone[];
  showRiskAreas: boolean; // the "Show risk areas" switch, off by default
  spots: SafeSpot[];
  routes: SafeRoute[];
  selectedRouteId: string | null;
  destination: LatLng | null;
  onZonePress: (zone: RiskZone) => void;
  onSpotPress: (spot: SafeSpot) => void;
  onRoutePress: (id: string) => void;
  // Increase this number to move the camera back to the user.
  recenterKey: number;
};

const MUMBAI = { latitude: 19.076, longitude: 72.8777, latitudeDelta: 0.15, longitudeDelta: 0.15 };
const EDGE = { top: 160, right: 40, bottom: 320, left: 40 };

// The routes that are not selected: thin grey lines, tap one to choose it.
const OtherRoutes = memo(function OtherRoutes({ routes, selectedRouteId, onRoutePress, color }: { routes: SafeRoute[]; selectedRouteId: string | null; onRoutePress: (id: string) => void; color: string }) {
  return (
    <>
      {routes.filter(r => r.id !== selectedRouteId).map(route => (
        <Polyline key={route.id} coordinates={route.coordinates} strokeColor={color} strokeWidth={4} zIndex={1} tappable onPress={() => onRoutePress(route.id)} />
      ))}
    </>
  );
});

// Google map. Default view: Safe Spots only. With routes: the chosen route in colours, the areas it
// crosses (faded) and police nearby. All risk zones appear only when showRiskAreas is on.
// (MapCanvas.web.tsx is used instead on the web, where react-native-maps is not available.)
export const MapCanvas = memo(function MapCanvas({ user, zones, showRiskAreas, spots, routes, selectedRouteId, destination, onZonePress, onSpotPress, onRoutePress, recenterKey }: MapCanvasProps) {
  const { colors } = useTheme();
  const map = useRef<MapView>(null);
  const selected = routes.find(r => r.id === selectedRouteId) ?? null;
  const planning = routes.length > 0;
  const startRegion: MapRegion = user ? { ...user, latitudeDelta: 0.03, longitudeDelta: 0.03 } : MUMBAI;
  // The visible part of the map. Updated only when the user stops moving it.
  const [region, setRegion] = useState(startRegion);
  const shownSpots = useMemo(() => visibleSpots(spots, region), [spots, region]);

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
      initialRegion={startRegion}
      onRegionChangeComplete={setRegion}
      showsUserLocation
      showsMyLocationButton={false}
      toolbarEnabled={false}
    >
      {!planning && showRiskAreas ? <ZoneLayer zones={zones} onZonePress={onZonePress} pinBorder={colors.white} /> : null}
      {!planning ? <SafeSpotLayer spots={shownSpots} onPress={onSpotPress} border={colors.white} size={smallPinsAt(region) ? 20 : 28} /> : null}
      {selected ? <RouteZoneLayer route={selected} /> : null}
      <OtherRoutes routes={routes} selectedRouteId={selectedRouteId} onRoutePress={onRoutePress} color={withAlpha(colors.textSecondary, 0.7)} />
      {selected ? <ColouredRoute route={selected} width={6} fallbackColor={colors.primary} /> : null}
      {selected?.policeNearby?.length ? <SafeSpotLayer spots={selected.policeNearby} onPress={onSpotPress} border={colors.white} size={36} /> : null}
      {destination ? <Marker coordinate={destination} pinColor={colors.primary} /> : null}
    </MapView>
  );
});
