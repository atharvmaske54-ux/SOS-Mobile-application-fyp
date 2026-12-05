import { Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';

// Purple rounded tile with the white shield + "GuardianX", as on the splash, login and sign-up designs.
export function AppLogo({ size = 'medium' }: { size?: 'medium' | 'large' }) {
  const { colors, shadows } = useTheme();
  const large = size === 'large';
  const tile = large ? 110 : 80;

  return (
    <View style={{ alignItems: 'center' }} accessibilityRole="image" accessibilityLabel="GuardianX">
      <View
        style={[
          { width: tile, height: tile, borderRadius: radius.xxl, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginBottom: spacing.md },
          shadows.primaryGlow,
        ]}
      >
        <FontAwesome5 name="shield-alt" size={large ? 56 : 42} color={colors.white} />
      </View>
      <Text style={{ fontSize: large ? fontSize.h1 : fontSize.heading, fontWeight: fontWeight.heavy, color: colors.text, letterSpacing: 1 }}>GuardianX</Text>
    </View>
  );
}
