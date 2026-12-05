import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { AppProvider, useAppContext } from '../context/AppContext';
import { useTheme } from '../hooks/useTheme';
import AIChatbotFloating from '../components/AIChatbotFloating';
import { fetchServerHealth } from '../services/api';

// The free server sleeps after 15 idle minutes and takes ~30-60 s to wake. Pinging it as soon as
// the app opens means it is usually awake by the time the user taps SOS, Nearby or the assistant.
let serverWarmUpSent = false;
function warmUpServer() {
  if (serverWarmUpSent) return;
  serverWarmUpSent = true;
  void fetchServerHealth();
}

function InnerLayout() {
  useEffect(warmUpServer, []);

  const { theme } = useAppContext();
  const { colors, isDark } = useTheme();
  const { status } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const inAuthArea = segments[0] === 'auth';
  // The splash screen (app/index.tsx) is the only route with no segments.
  const onSplash = (segments as string[]).length === 0;
  const onMap = (segments as string[]).includes('map');
  const onIncomingCall = (segments as string[]).includes('incoming-call');

  // Route guard: logged-out users can only see the auth screens. This also handles an
  // expired session (the API layer logs the user out, and this sends them to Login).
  useEffect(() => {
    if (status === 'signedOut' && !inAuthArea && !onSplash) router.replace('/auth/login');
    if (status === 'signedIn' && inAuthArea) router.replace('/(tabs)');
  }, [status, inAuthArea, onSplash, router]);

  const header = { headerShown: true, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text };

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {/* key={theme}: screens not yet moved to useTheme() re-read the colours when the theme changes. */}
      <Stack key={theme} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="auth" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="contacts" options={{ ...header, title: 'Trusted Contacts' }} />
        <Stack.Screen name="alerts" options={{ ...header, title: 'Risk Alerts' }} />
        <Stack.Screen name="fake-call" options={{ ...header, title: 'Fake Call Setup' }} />
        <Stack.Screen name="incoming-call" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="voice-sos" options={{ ...header, title: 'Voice-Activated SOS' }} />
        <Stack.Screen name="check-in" options={{ ...header, title: 'Safety Check-In' }} />
        <Stack.Screen name="share-location" options={{ ...header, title: 'Live Location' }} />
        <Stack.Screen name="journey" options={{ ...header, title: 'Journey Monitor' }} />
        <Stack.Screen name="nearby-services" options={{ ...header, title: 'Nearby Emergency Services' }} />
        <Stack.Screen name="report-incident" options={{ ...header, title: 'Report Safety Incident' }} />
      </Stack>
      {/* The assistant is only for logged-in users, never over the login screens, and not on the
          Map tab or Incoming Call screen where its floating button would cover action buttons. */}
      {status === 'signedIn' && !inAuthArea && !onSplash && !onMap && !onIncomingCall ? <AIChatbotFloating /> : null}
    </>
  );
}

export default function RootLayout() {
  const [loaded] = useFonts({
    FontAwesome5_Solid: require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/FontAwesome5_Solid.ttf'),
    FontAwesome5_Regular: require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/FontAwesome5_Regular.ttf'),
  });

  if (!loaded) return null;

  return (
    <AuthProvider>
      <AppProvider>
        <InnerLayout />
      </AppProvider>
    </AuthProvider>
  );
}
