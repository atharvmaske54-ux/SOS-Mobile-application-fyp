import { ReactNode } from 'react';
import { StyleProp, Text, TextStyle, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';

// Big page title + grey description, as on the Check-In, Live Location and Fake Call screens.
export function ScreenTitle({ title, subtitle, tone = 'primary' }: { title: string; subtitle?: string; tone?: 'primary' | 'danger' }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: spacing.xxl }}>
      <Text style={{ fontSize: fontSize.h1, fontWeight: fontWeight.bold, color: colors[tone], marginBottom: spacing.xs }} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={{ fontSize: fontSize.body, color: colors.textSecondary, lineHeight: 24 }}>{subtitle}</Text> : null}
    </View>
  );
}

// Small uppercase heading above a group of options ("SELECT DURATION").
export function SectionLabel({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return (
    <Text
      style={[{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: colors.text, marginBottom: spacing.md, textTransform: 'uppercase', letterSpacing: 1 }, style]}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

// Coloured pill with a dot, like the "Safe Zone" badge on the home screen.
export function Badge({ label, color, background }: { label: string; color: string; background: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: background, paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radius.md }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, marginRight: 6 }} />
      <Text style={{ color, fontSize: fontSize.caption, fontWeight: fontWeight.bold }}>{label}</Text>
    </View>
  );
}
