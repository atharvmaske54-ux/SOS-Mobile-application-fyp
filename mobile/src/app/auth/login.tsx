import { useState } from 'react';
import { Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, AppLogo, TextField, AppButton, StateView } from '../../components/ui';
import { GoogleLogin } from '../../components/auth/GoogleLogin';
import { useAuth } from '../../context/AuthContext';
import { useForm } from '../../hooks/useForm';
import { useTheme } from '../../hooks/useTheme';
import { validateEmail } from '../../utils/validation';
import { fontSize, fontWeight, layout, spacing } from '../../constants/theme';

export default function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { login } = useAuth();
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm(
    { email: '', password: '' },
    { email: validateEmail, password: v => (v ? null : 'Enter your password.') }
  );

  const handleLogin = async () => {
    setServerError(null);
    if (!form.validate()) return;
    setLoading(true);
    const result = await login(form.values.email, form.values.password);
    setLoading(false);
    // On success the route guard in _layout opens Home.
    if (!result.ok) setServerError(result.error);
  };

  return (
    <Screen keyboard contentStyle={{ justifyContent: 'center', padding: spacing.xl }}>
      <View style={{ alignItems: 'center', marginBottom: spacing.xxl }}>
        <AppLogo />
        <Text style={{ fontSize: fontSize.h1, fontWeight: fontWeight.bold, color: colors.text, marginTop: spacing.xs }} accessibilityRole="header">
          Welcome Back
        </Text>
        <Text style={{ fontSize: fontSize.small, color: colors.textSecondary, marginTop: spacing.xs }}>Sign in to continue your journey</Text>
      </View>

      <TextField
        icon="envelope"
        placeholder="Email Address"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        value={form.values.email}
        onChangeText={form.setField('email')}
        error={form.errors.email}
      />
      <TextField
        icon="lock"
        placeholder="Password"
        secureToggle
        autoComplete="password"
        textContentType="password"
        value={form.values.password}
        onChangeText={form.setField('password')}
        error={form.errors.password}
        onSubmitEditing={handleLogin}
        returnKeyType="go"
      />

      {serverError ? <StateView state="error" message={serverError} /> : null}

      <AppButton title="Login" icon="sign-in-alt" iconRight onPress={handleLogin} loading={loading} style={{ marginTop: spacing.xs }} />

      <GoogleLogin disabled={loading} />

      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: spacing.xl }}>
        <Text style={{ color: colors.textSecondary, fontSize: fontSize.body }}>Don&apos;t have an account? </Text>
        <Pressable
          onPress={() => router.push('/auth/register')}
          accessibilityRole="link"
          style={{ minHeight: layout.minTouch, justifyContent: 'center' }}
        >
          <Text style={{ color: colors.primary, fontWeight: fontWeight.bold, fontSize: fontSize.body }}>Sign Up</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
