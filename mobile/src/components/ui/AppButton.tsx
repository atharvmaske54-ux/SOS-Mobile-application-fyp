import { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleProp, Text, View, ViewStyle } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, layout, radius, spacing } from '../../constants/theme';

type Variant = 'primary' | 'danger' | 'outlineDanger' | 'secondary' | 'soft';

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  // 'large' = the 60 dp login button; 'medium' = timer/sharing buttons.
  size?: 'large' | 'medium';
  icon?: ComponentProps<typeof FontAwesome5>['name'];
  // Icon after the text, as on the "Login ->" button in the design.
  iconRight?: boolean;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

// One button for the whole app, so every button shares the same height,
// corner radius, loading spinner and disabled look.
export function AppButton({ title, onPress, variant = 'primary', size = 'large', icon, iconRight, loading, disabled, style }: Props) {
  const { colors, shadows } = useTheme();

  const look = {
    primary: { bg: colors.primary, fg: colors.white, border: 'transparent', glow: shadows.primaryGlow },
    danger: { bg: colors.danger, fg: colors.white, border: 'transparent', glow: null },
    outlineDanger: { bg: colors.card, fg: colors.danger, border: colors.danger, glow: null },
    secondary: { bg: colors.border, fg: colors.text, border: 'transparent', glow: null },
    soft: { bg: colors.primaryLight, fg: colors.primary, border: 'transparent', glow: null },
  }[variant];

  const large = size === 'large';
  const isDisabled = disabled || loading;
  const iconEl = icon ? <FontAwesome5 name={icon} size={large ? 18 : 16} color={look.fg} /> : null;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      style={({ pressed }) => [
        {
          height: large ? layout.controlHeight : undefined,
          minHeight: layout.minTouch,
          paddingVertical: large ? 0 : spacing.md,
          paddingHorizontal: spacing.xl,
          borderRadius: large ? radius.lg : radius.md,
          backgroundColor: look.bg,
          borderWidth: variant === 'outlineDanger' ? 1.5 : 0,
          borderColor: look.border,
          justifyContent: 'center',
          alignItems: 'center',
          opacity: isDisabled ? 0.6 : pressed ? 0.85 : 1,
        },
        look.glow,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <View style={{ flexDirection: iconRight ? 'row-reverse' : 'row', alignItems: 'center', gap: spacing.xs }}>
          {iconEl}
          <Text style={{ color: look.fg, fontSize: large ? fontSize.large : fontSize.body, fontWeight: fontWeight.bold, letterSpacing: 0.5 }}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
