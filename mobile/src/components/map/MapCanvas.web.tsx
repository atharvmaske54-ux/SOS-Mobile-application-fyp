import { Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, spacing } from '../../constants/theme';
import type { MapCanvasProps } from './MapCanvas';

// react-native-maps has no web version. The rest of the Map screen (search, route cards)
// still works on the web for testing; the map itself is only drawn in the Android app.
export function MapCanvas({ spots, routes }: MapCanvasProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', padding: spacing.xl }}>
      <FontAwesome5 name="map" size={40} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary, fontSize: fontSize.body, textAlign: 'center', marginTop: spacing.sm }}>
        The map is shown in the Android app.{'\n'}
        {spots.length} police stations and hospitals{routes.length ? `, ${routes.length} route(s) found` : ''}.
      </Text>
    </View>
  );
}
