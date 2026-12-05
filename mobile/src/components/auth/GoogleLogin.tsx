import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../hooks/useTheme';
import { StateView } from '../ui';
import { fontSize, fontWeight, layout, radius, spacing } from '../../constants/theme';

// "OR CONTINUE WITH" divider + Google button, shared by Login and Sign Up.
export function GoogleLogin({ disabled }: { disabled?: boolean }) {
  const { colors, shadows } = useTheme();
  const { loginWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPress = async () => {
    setError(null);
    setBusy(true);
    const result = await loginWithGoogle();
    setBusy(false);
    // Success is handled by the route guard (it opens Home). Closing the picker is not an error.
    if (!result.ok && !('cancelled' in result)) {
      setError(result.error);
      if (Platform.OS !== 'web') Alert.alert('Google sign-in', result.error);
    }
  };

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: spacing.xl }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        <Text style={{ paddingHorizontal: spacing.md, fontSize: fontSize.caption, color: colors.textSecondary, fontWeight: fontWeight.semibold, letterSpacing: 1 }}>
          OR CONTINUE WITH
        </Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      </View>

      <Pressable
        onPress={onPress}
        disabled={disabled || busy}
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        style={({ pressed }) => [
          {
            flexDirection: 'row',
            height: 56,
            minHeight: layout.minTouch,
            backgroundColor: colors.card,
            borderRadius: radius.lg,
            justifyContent: 'center',
            alignItems: 'center',
            borderWidth: 1,
            borderColor: colors.inputBorder,
            opacity: disabled || busy ? 0.6 : pressed ? 0.85 : 1,
          },
          shadows.subtle,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <FontAwesome5 name="google" size={20} color={colors.google} />
            <Text style={{ marginLeft: spacing.sm, fontSize: fontSize.body, fontWeight: fontWeight.semibold, color: colors.text }}>Google</Text>
          </>
        )}
      </Pressable>
      {error ? (
        <View style={{ marginTop: spacing.sm }}>
          <StateView state="error" message={error} />
        </View>
      ) : null}
    </>
  );
}
