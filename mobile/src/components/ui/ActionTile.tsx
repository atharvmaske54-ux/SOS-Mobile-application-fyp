import { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';
import { PressableScale } from './PressableScale';

type Props = {
  icon: ComponentProps<typeof FontAwesome5>['name'];
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'safe' | 'danger';
};

// The square tile from the home screen (Contacts, Alerts). Place two in a row.
export function ActionTile({ icon, label, onPress, tone = 'primary' }: Props) {
  const { colors, shadows } = useTheme();
  const fg = colors[tone];
  const bg = { primary: colors.primaryLight, safe: colors.safeLight, danger: colors.dangerLight }[tone];

  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      containerStyle={{ flex: 1 }}
      style={[{ backgroundColor: colors.card, padding: spacing.lg, borderRadius: radius.xl, alignItems: 'center' }, shadows.card]}
    >
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: bg, justifyContent: 'center', alignItems: 'center', marginBottom: spacing.md }}>
        <FontAwesome5 name={icon} size={24} color={fg} />
      </View>
      <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: colors.text }} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}
