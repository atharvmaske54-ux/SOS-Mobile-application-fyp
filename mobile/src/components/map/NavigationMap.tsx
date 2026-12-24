import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { LatLng, SafeRoute } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { ColouredRoute, RouteZoneLayer, SafeSpotLayer } from './layers';

export type NavigationMapProps = {
  route: SafeRoute;
  destination: LatLng;
  user: LatLng | null;
  heading: number;        // direction of travel in degrees (0 = north)
  following: boolean;     // true = camera follows the user
  onUserPan: () => void;  // the user dragged the map, so stop following
};

// Navigation camera: close (zoom 17), tilted 45° and turned so "up" is the way you are going.
const ZOOM = 17;
const TILT = 45;

// The map on the Navigation screen: the route in green/yellow/red, the areas it crosses (faded),
// police within 500 m, the destination and the user's dot.
// (NavigationMap.web.tsx is used on the web, where react-native-maps does not exist.)
export function NavigationMap({ route, destination, user, heading, following, onUserPan }: NavigationMapProps) {
  const { colors } = useTheme();
  const map = useRef<MapView>(null);

  // Move the camera with the user on every GPS update while following is on.
  useEffect(() => {
    if (!user || !following) return;
    map.current?.animateCamera({ center: user, zoom: ZOOM, pitch: TILT, heading }, { duration: 800 });
  }, [user, heading, following]);

  return (
    <MapView
      ref={map}
      provider={PROVIDER_GOOGLE}
      style={StyleSheet.absoluteFill}
      initialCamera={{ center: user ?? route.coordinates[0] ?? destination, zoom: ZOOM, pitch: TILT, heading, altitude: 0 }}
      showsUserLocation
      showsMyLocationButton={false}
      showsCompass={false}
      toolbarEnabled={false}
      onPanDrag={onUserPan}
    >
      <RouteZoneLayer route={route} />
      <ColouredRoute route={route} width={7} fallbackColor={colors.primary} />
      {route.policeNearby?.length ? <SafeSpotLayer spots={route.policeNearby} border={colors.white} size={36} /> : null}
      <Marker coordinate={destination} pinColor={colors.primary} />
    </MapView>
  );
}
