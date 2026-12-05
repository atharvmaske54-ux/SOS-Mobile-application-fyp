import { ReactNode, useState } from 'react';
import { Animated, Pressable, StyleProp, ViewStyle } from 'react-native';

type Props = {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  // Style of the outer touch area, e.g. { flex: 1 } inside a row.
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  children: ReactNode;
};

// The small "press-in shrink" used by the home screen cards, made reusable.
export function PressableScale({ onPress, onLongPress, disabled, style, containerStyle, accessibilityLabel, children }: Props) {
  // useState (not useRef().current) creates the value once without reading a ref
  // during render, which the React Compiler enabled in app.json requires.
  const [scale] = useState(() => new Animated.Value(1));
  const animateTo = (toValue: number) => Animated.spring(scale, { toValue, useNativeDriver: true }).start();

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      onPressIn={() => animateTo(0.95)}
      onPressOut={() => animateTo(1)}
      style={containerStyle}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}
