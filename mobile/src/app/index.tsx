import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { AppLogo } from '../components/ui/AppLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../hooks/useTheme';
import { fontSize, fontWeight, spacing } from '../constants/theme';

// Show the logo briefly so the start-up does not flash, then go to Home if a saved
// session exists (stay logged in) or to Login otherwise.
const MIN_SPLASH_MS = 1200;

export default function SplashScreen() {
  const { status } = useAuth();
  const { colors } = useTheme();
  const [minTimeDone, setMinTimeDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setMinTimeDone(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  if (minTimeDone && status === 'signedIn') return <Redirect href="/(tabs)" />;
  if (minTimeDone && status === 'signedOut') return <Redirect href="/auth/login" />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }}>
      <AppLogo size="large" />
      <Text style={{ fontSize: fontSize.body, color: colors.textSecondary, marginTop: spacing.sm, fontWeight: fontWeight.medium }}>
        Navigate Smart. Stay Safe.
      </Text>
    </View>
  );
}
