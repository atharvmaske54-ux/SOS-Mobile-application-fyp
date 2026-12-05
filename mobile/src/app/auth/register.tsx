import { useState } from 'react';
import { Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, AppLogo, TextField, AppButton, StateView } from '../../components/ui';
import { GoogleLogin } from '../../components/auth/GoogleLogin';
import { useAuth } from '../../context/AuthContext';
import { useForm } from '../../hooks/useForm';
import { useTheme } from '../../hooks/useTheme';
import { getCurrentLocation } from '../../services/locationService';
import { validateEmail, validateName, validatePassword, validatePhone, validateRequired } from '../../utils/validation';
import { fontSize, fontWeight, layout, spacing } from '../../constants/theme';

export default function RegisterScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { register } = useAuth();
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm(
    { name: '', email: '', phone: '', address: '', password: '' },
    {
      name: validateName,
      email: validateEmail,
      phone: validatePhone,
      address: v => validateRequired(v, 'your home address'),
      password: validatePassword,
    }
  );

  const handleRegister = async () => {
    setServerError(null);
    if (!form.validate()) return;
    setLoading(true);
    // Saving the GPS position with the address is optional: if location is off or
    // refused, the account is still created with the typed address.
    const here = await getCurrentLocation();
    const result = await register({ ...form.values, location: here.ok ? here.coords : undefined });
    setLoading(false);
    if (!result.ok) setServerError(result.error);
  };

  return (
    <Screen keyboard contentStyle={{ justifyContent: 'center', padding: spacing.xl }}>
      <View style={{ alignItems: 'center', marginBottom: spacing.xxl }}>
        <AppLogo />
        <Text style={{ fontSize: fontSize.h1, fontWeight: fontWeight.bold, color: colors.text, marginTop: spacing.xs }} accessibilityRole="header">
          Create Account
        </Text>
        <Text style={{ fontSize: fontSize.small, color: colors.textSecondary, marginTop: spacing.xs }}>Empowering your safety journey</Text>
      </View>

      <TextField icon="user" placeholder="Full Name" autoComplete="name" value={form.values.name} onChangeText={form.setField('name')} error={form.errors.name} />
      <TextField
        icon="envelope"
        placeholder="Email Address"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        value={form.values.email}
        onChangeText={form.setField('email')}
        error={form.errors.email}
      />
      <TextField
        icon="phone"
        placeholder="Phone Number"
        keyboardType="phone-pad"
        autoComplete="tel"
        value={form.values.phone}
        onChangeText={form.setField('phone')}
        error={form.errors.phone}
      />
      <TextField icon="map-marker-alt" placeholder="Home Address" value={form.values.address} onChangeText={form.setField('address')} error={form.errors.address} />
      <TextField
        icon="lock"
        placeholder="Password (8+ characters, letters and numbers)"
        secureToggle
        autoComplete="new-password"
        value={form.values.password}
        onChangeText={form.setField('password')}
        error={form.errors.password}
      />

      {serverError ? <StateView state="error" message={serverError} /> : null}

      <AppButton title="Sign Up" icon="user-plus" iconRight onPress={handleRegister} loading={loading} style={{ marginTop: spacing.xs }} />

      <GoogleLogin disabled={loading} />

      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: spacing.xl }}>
        <Text style={{ color: colors.textSecondary, fontSize: fontSize.body }}>Already have an account? </Text>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
          accessibilityRole="link"
          style={{ minHeight: layout.minTouch, justifyContent: 'center' }}
        >
          <Text style={{ color: colors.primary, fontWeight: fontWeight.bold, fontSize: fontSize.body }}>Sign In</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
