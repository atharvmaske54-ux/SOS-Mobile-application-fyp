import { ComponentProps } from 'react';
import { StyleProp, Text, View, ViewStyle } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';
import { PressableScale } from './PressableScale';

type Props = {
  icon: ComponentProps<typeof FontAwesome5>['name'];
  title: string;
  subtitle?: string;
  onPress: () => void;
  // Coloured banner look (e.g. "Safety Check-In Active"); default is a plain card.
  tone?: 'default' | 'safe' | 'primary' | 'danger';
  style?: StyleProp<ViewStyle>;
};

// The full-width "icon + label + chevron" card from the home screen
// (Simulate Fake Call, Safety Check-In Timer, active-feature banners...).
export function ActionRow({ icon, title, subtitle, onPress, tone = 'default', style }: Props) {
  const { colors, shadows } = useTheme();

  const tint = {
    default: { fg: colors.primary, bg: colors.card, border: 'transparent' },
    safe: { fg: colors.safe, bg: colors.safeLight, border: colors.safe },
    primary: { fg: colors.primary, bg: colors.primaryLight, border: colors.primary },
    danger: { fg: colors.danger, bg: colors.dangerLight, border: colors.danger },
  }[tone];
  const isBanner = tone !== 'default';

  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: tint.bg,
          borderColor: tint.border,
          borderWidth: isBanner ? 1 : 0,
          padding: spacing.xl,
          borderRadius: radius.xl,
          marginBottom: spacing.md,
        },
        shadows.card,
        style,
      ]}
    >
      <FontAwesome5 name={icon} size={isBanner ? 24 : 20} color={tint.fg} style={{ marginRight: spacing.md }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: tint.fg }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: fontSize.small, color: colors.textSecondary }}>{subtitle}</Text> : null}
      </View>
      <FontAwesome5 name="chevron-right" size={16} color={isBanner ? tint.fg : colors.textSecondary} />
    </PressableScale>
  );
}
