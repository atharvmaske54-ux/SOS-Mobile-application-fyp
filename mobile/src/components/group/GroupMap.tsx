import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { useTheme } from '../../hooks/useTheme';
import { fontWeight } from '../../constants/theme';
import { LatLng } from '../../types';

export type GroupMapPin = {
  id: string;
  name: string;
  coordinate: LatLng;
  live: boolean;
  subtitle: string;
};

export type GroupMapProps = {
  user: LatLng | null;
  pins: GroupMapPin[];
};

const MUMBAI = { latitude: 19.076, longitude: 72.8777, latitudeDelta: 0.15, longitudeDelta: 0.15 };
const EDGE = { top: 50, right: 50, bottom: 50, left: 50 };

// Google map with you (blue dot) and each group member as a lettered pin.
// (GroupMap.web.tsx is used on the web, where react-native-maps is not available.)
export function GroupMap({ user, pins }: GroupMapProps) {
  const { colors } = useTheme();
  const map = useRef<MapView>(null);
  const pinKey = pins.map(p => p.id).join(',');

  // Fit everyone in view when members are added or removed, not on every refresh.
  useEffect(() => {
    const points = [...pins.map(p => p.coordinate), ...(user ? [user] : [])];
    if (points.length > 1) map.current?.fitToCoordinates(points, { edgePadding: EDGE, animated: true });
    else if (points.length === 1) map.current?.animateToRegion({ ...points[0], latitudeDelta: 0.03, longitudeDelta: 0.03 }, 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey, user === null]);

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
      {pins.map(pin => (
        <Marker
          key={pin.id}
          coordinate={pin.coordinate}
          title={pin.name}
          description={pin.subtitle}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={false}
          accessibilityLabel={`${pin.name}, ${pin.subtitle}`}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: pin.live ? colors.primary : colors.textSecondary,
              borderWidth: 3,
              borderColor: colors.white,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text style={{ color: colors.white, fontWeight: fontWeight.bold }}>{pin.name.charAt(0).toUpperCase()}</Text>
          </View>
        </Marker>
      ))}
    </MapView>
  );
}
