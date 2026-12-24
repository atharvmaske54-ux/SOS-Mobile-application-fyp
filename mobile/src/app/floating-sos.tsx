import { ComponentProps } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel } from '../components/ui';
import { useFloatingSos } from '../hooks/useFloatingSos';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import * as floatingSos from '../services/floatingSosService';
import { fontSize, fontWeight, Palette, spacing } from '../constants/theme';

type Step = {
  kind: floatingSos.FloatingPermission;
  icon: ComponentProps<typeof FontAwesome5>['name'];
  title: string;
  why: string; // shown before Android's own dialog
};

const REQUIRED: Step[] = [
  { kind: 'location', icon: 'location-arrow', title: 'Precise location', why: 'So your SOS message contains a map link to where you are. Choose "Precise" and "While using the app".' },
  { kind: 'sms', icon: 'sms', title: 'Send SMS', why: 'So the bubble can message your trusted contacts by itself. SMS is sent only when you trigger an SOS, and costs what your mobile plan charges.' },
  { kind: 'overlay', icon: 'layer-group', title: 'Display over other apps', why: 'So the SOS bubble stays visible over WhatsApp, YouTube and your home screen. Find GuardianX in the list and switch it on, then come back.' },
];

const RECOMMENDED: Step[] = [
  { kind: 'call', icon: 'phone-alt', title: 'Phone calls', why: 'So GuardianX can call your chosen contact or helpline after the SOS message. Choose who in Settings → After SOS, call.' },
  { kind: 'notifications', icon: 'bell', title: 'Notifications', why: 'Shows whether your SOS was sent, and gives you an SOS button on the lock screen.' },
  { kind: 'battery', icon: 'battery-full', title: 'No battery limits', why: 'Stops Android from closing the bubble to save battery.' },
  { kind: 'backgroundLocation', icon: 'power-off', title: 'Location "Allow all the time"', why: 'Needed only to bring the bubble back by itself after the phone restarts. Without it, open GuardianX once after a restart.' },
];

// Explains every permission in plain words before the system dialog, then turns the bubble on.
export default function FloatingSosScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const { state, permissions, refresh, ready } = useFloatingSos();

  if (!floatingSos.isSupported) {
    return (
      <Screen edges={['bottom']}>
        <ScreenTitle title="Floating SOS bubble" subtitle="Available in the Android app build" />
      </Screen>
    );
  }

  const allow = async (step: Step) => {
    if (step.kind === 'backgroundLocation' && !permissions?.location) {
      Alert.alert('Precise location first', 'Allow precise location above, then try this one again.');
      return;
    }
    const canAsk = await floatingSos.requestPermission(step.kind);
    await refresh();
    if (!canAsk) {
      Alert.alert('Allow it in Settings', `Android will not ask again. Open App settings → Permissions and allow "${step.title}".`, [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => void Linking.openSettings() },
      ]);
    }
  };

  const toggle = () => {
    if (state?.enabled) floatingSos.turnOff();
    else {
      const problem = floatingSos.turnOn(colors.danger);
      if (problem) Alert.alert('Could not start the bubble', problem);
    }
    void refresh();
  };

  const row = (step: Step) => {
    const granted = permissions?.[step.kind] ?? false;
    return (
      <Card key={step.kind} style={styles.card}>
        <View style={styles.row}>
          <FontAwesome5 name={step.icon} size={18} color={granted ? colors.safe : colors.primary} style={styles.icon} />
          <Text style={styles.title}>{step.title}</Text>
          {granted ? <Badge label="Allowed" color={colors.safe} background={colors.safeLight} /> : null}
        </View>
        <Text style={styles.text}>{step.why}</Text>
        {granted ? null : <AppButton title="Allow" variant="soft" size="medium" onPress={() => void allow(step)} style={styles.button} />}
      </Card>
    );
  };

  return (
    <Screen edges={['bottom']}>
      <ScreenTitle
        title="Floating SOS bubble"
        subtitle="A small red SOS button that stays on top of other apps. Tap it, and after a 3-second countdown your location is sent by SMS to your trusted contacts."
      />

      {state?.contacts === 0 ? (
        <Text style={styles.warning}>Add trusted contacts in GuardianX first. Without contacts, no SOS can be sent.</Text>
      ) : null}

      <SectionLabel>Needed</SectionLabel>
      {REQUIRED.map(row)}

      <AppButton
        title={state?.enabled ? 'Turn off the bubble' : 'Turn on the bubble'}
        icon="shield-alt"
        variant={state?.enabled ? 'outlineDanger' : 'danger'}
        disabled={!ready && !state?.enabled}
        onPress={toggle}
        style={styles.main}
      />

      <SectionLabel>Recommended</SectionLabel>
      {RECOMMENDED.map(row)}

      <SectionLabel>If something does not work</SectionLabel>
      <Card style={styles.card}>
        <Text style={styles.text}>
          • Xiaomi, Oppo, Vivo, Realme, OnePlus: also turn on Autostart (or &quot;Auto launch&quot;) and set battery use to
          &quot;No restrictions&quot; or &quot;Allow background activity&quot; for GuardianX in the phone&apos;s settings.{'\n\n'}
          • &quot;Restricted setting&quot; message or a greyed-out switch: open App settings, tap ⋮ at the top right, choose
          &quot;Allow restricted settings&quot;, then try again.{'\n\n'}
          • On a locked screen the bubble is hidden by Android. Use the SOS button in the GuardianX notification.{'\n\n'}
          • To hide the bubble, drag it onto the ✕ at the bottom of the screen.
        </Text>
        <AppButton title="Open App settings" icon="cog" variant="secondary" size="medium" onPress={() => void Linking.openSettings()} style={styles.button} />
      </Card>
    </Screen>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    card: { marginBottom: spacing.md },
    row: { flexDirection: 'row', alignItems: 'center' },
    icon: { width: 26, marginRight: spacing.xs },
    title: { flex: 1, fontSize: fontSize.body, fontWeight: fontWeight.bold, color: c.text },
    text: { fontSize: fontSize.small, color: c.textSecondary, lineHeight: 20, marginTop: spacing.xs },
    button: { marginTop: spacing.md },
    main: { marginTop: spacing.xs, marginBottom: spacing.xl },
    warning: { fontSize: fontSize.small, fontWeight: fontWeight.semibold, color: c.danger, marginBottom: spacing.md },
  });
