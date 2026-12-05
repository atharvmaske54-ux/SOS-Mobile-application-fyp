import { Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, spacing } from '../../constants/theme';
import type { GroupMapProps } from './GroupMap';

// react-native-maps has no web version, so the web build shows a placeholder.
// The member list under the map still shows everyone's status on the web.
export function GroupMap({ pins }: GroupMapProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', padding: spacing.xl }}>
      <FontAwesome5 name="map-marked-alt" size={34} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary, fontSize: fontSize.body, textAlign: 'center', marginTop: spacing.sm }}>
        The group map is shown in the Android app.{'\n'}
        {pins.length} member(s) currently on the map.
      </Text>
    </View>
  );
}
