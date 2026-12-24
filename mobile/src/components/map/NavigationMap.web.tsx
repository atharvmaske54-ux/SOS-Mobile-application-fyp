import { Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, spacing } from '../../constants/theme';
import type { NavigationMapProps } from './NavigationMap';

// react-native-maps has no web version; navigation is only drawn in the Android app.
export function NavigationMap({ route }: NavigationMapProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', padding: spacing.xl }}>
      <FontAwesome5 name="map" size={40} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary, fontSize: fontSize.body, textAlign: 'center', marginTop: spacing.sm }}>
        Navigation map is shown in the Android app ({route.coordinates.length} route points).
      </Text>
    </View>
  );
}
