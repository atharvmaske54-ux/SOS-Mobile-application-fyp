import { ComponentProps } from 'react';
import { Pressable } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { layout, radius } from '../../constants/theme';

type Props = {
  icon: ComponentProps<typeof FontAwesome5>['name'];
  onPress: () => void;
  // Required: icon-only buttons have no visible text for screen readers.
  accessibilityLabel: string;
  color?: string;
  // 'bordered' = the round theme-toggle look; 'plain' = icon only (edit/delete).
  variant?: 'bordered' | 'plain';
  solid?: boolean;
};

// Icon-only button that is always at least 44x44 so it is easy to tap.
export function IconButton({ icon, onPress, accessibilityLabel, color, variant = 'plain', solid }: Props) {
  const { colors } = useTheme();
  const bordered = variant === 'bordered';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
      style={({ pressed }) => ({
        width: layout.minTouch,
        height: layout.minTouch,
        borderRadius: radius.round,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: bordered ? colors.card : 'transparent',
        borderWidth: bordered ? 1 : 0,
        borderColor: colors.border,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <FontAwesome5 name={icon} size={18} solid={solid} color={color ?? colors.primary} />
    </Pressable>
  );
}
