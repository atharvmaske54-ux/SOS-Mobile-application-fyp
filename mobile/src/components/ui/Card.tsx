import { ReactNode } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radius, spacing } from '../../constants/theme';

type Props = { children: ReactNode; style?: StyleProp<ViewStyle> };

// The white (or dark grey) rounded card used on the home screen and timers.
export function Card({ children, style }: Props) {
  const { colors, shadows } = useTheme();
  return (
    <View style={[{ backgroundColor: colors.card, borderRadius: radius.xl, padding: spacing.xl }, shadows.card, style]}>
      {children}
    </View>
  );
}
