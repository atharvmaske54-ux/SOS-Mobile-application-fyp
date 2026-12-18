import { memo, useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { LatLng, RiskZone } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { riskColors } from '../../constants/theme';
import { withAlpha } from '../../utils/color';

export type NavigationMapProps = {
  path: LatLng[];
  zones: RiskZone[];
  destination: LatLng;
  user: LatLng | null;
  heading: number;        // direction of travel in degrees (0 = north)
  following: boolean;     // true = camera follows the user
  onUserPan: () => void;  // the user dragged the map, so stop following
};

// Navigation camera: close (zoom 17), tilted 45° and turned so "up" is the way you are going.
const ZOOM = 17;
const TILT = 45;

// Zone circles in their own memoised layer: the camera moves on every GPS update, but the
// 99 circles only need drawing again if the zones change.
const ZoneCircles = memo(function ZoneCircles({ zones }: { zones: RiskZone[] }) {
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
    </>
  );
});

// The map on the Navigation screen: route line, risk zones, destination and the user's dot.
// (NavigationMap.web.tsx is used on the web, where react-native-maps does not exist.)
export function NavigationMap({ path, zones, destination, user, heading, following, onUserPan }: NavigationMapProps) {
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
      initialCamera={{ center: user ?? path[0] ?? destination, zoom: ZOOM, pitch: TILT, heading, altitude: 0 }}
      showsUserLocation
      showsMyLocationButton={false}
      showsCompass={false}
      toolbarEnabled={false}
      onPanDrag={onUserPan}
    >
      <ZoneCircles zones={zones} />
      <Polyline coordinates={path} strokeColor={colors.primary} strokeWidth={7} zIndex={2} />
      <Marker coordinate={destination} pinColor={colors.primary} />
    </MapView>
  );
}
