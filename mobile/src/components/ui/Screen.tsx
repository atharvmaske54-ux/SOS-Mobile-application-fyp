import { ReactNode } from 'react';
import { ScrollView, StyleProp, View, ViewStyle, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, Edge } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { layout, spacing } from '../../constants/theme';

type Props = {
  children: ReactNode;
  // Most screens scroll; maps and full-screen layouts pass scroll={false}.
  scroll?: boolean;
  // Screens under a Stack header do not need the top safe-area inset again.
  edges?: Edge[];
  // Forms need the keyboard to push content up instead of covering inputs.
  keyboard?: boolean;
  padded?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
};

// Every screen is wrapped in this, so background, safe areas and side padding
// are identical everywhere instead of being repeated (and drifting) per screen.
export function Screen({ children, scroll = true, edges = ['top'], keyboard = false, padded = true, contentStyle }: Props) {
  const { colors } = useTheme();
  const padding = padded ? { padding: layout.screenPadding, paddingBottom: spacing.xxxl } : null;

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[{ flexGrow: 1 }, padding, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padding, contentStyle]}>{children}</View>
  );

  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.background }}>
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </SafeAreaView>
  );
}
