import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel, TextField } from '../components/ui';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { getPermissions, requestPermission } from '../services/floatingSosService';
import * as sosCall from '../services/sosCallService';
import { fontSize, fontWeight, Palette, spacing } from '../constants/theme';

// Settings → "After SOS, call": who is called, the phone permission, and the developer test mode.
export default function SosCallScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [settings, setSettings] = useState(sosCall.getCallSettings);
  const [canCall, setCanCall] = useState<boolean | null>(null);
  const [testNumber, setTestNumber] = useState(settings?.testNumber ?? '');
  const [numberError, setNumberError] = useState<string>();
  const [log, setLog] = useState(sosCall.getCallLog);

  // Only checks the permission; never asks for it.
  const refresh = useCallback(async () => {
    const permissions = await getPermissions();
    setCanCall(permissions.call);
    setSettings(sosCall.getCallSettings());
    setLog(sosCall.getCallLog());
  }, []);

  useEffect(() => {
    if (!sosCall.isSupported) return;
    // refresh only sets state after awaiting, so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const sub = AppState.addEventListener('change', s => s === 'active' && void refresh());
    return () => sub.remove();
  }, [refresh]);

  if (!settings) {
    return (
      <Screen edges={['bottom']}>
        <ScreenTitle title="Call after SOS" subtitle="Available in the Android app build" />
      </Screen>
    );
  }

  const choose = (target: sosCall.CallTarget) => {
    sosCall.setCallTarget(target);
    void refresh();
  };

  const allowCalls = async () => {
    const canAsk = await requestPermission('call');
    await refresh();
    if (!canAsk) {
      Alert.alert('Allow it in Settings', 'Android will not ask again. Open App settings → Permissions and allow "Phone".', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => void Linking.openSettings() },
      ]);
    }
  };

  const changeTestMode = (on: boolean) => {
    const apply = () => {
      sosCall.setTestMode(on);
      void refresh();
    };
    if (on) return apply();
    Alert.alert('Turn off TEST MODE?', 'After this, an SOS will call real people, helplines or police stations.', [
      { text: 'Keep it on', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: apply },
    ]);
  };

  const saveTestNumber = () => {
    const problem = sosCall.setTestNumber(testNumber);
    setNumberError(problem ?? undefined);
    if (!problem) Alert.alert('Saved', 'In TEST MODE every call goes to this number.');
    void refresh();
  };

  const preview = async () => {
    const plan = await sosCall.previewCall(settings.target);
    if (plan) Alert.alert('Nobody was called', plan.error ? `Problem: ${plan.error}` : `After an SOS: ${plan.text}`);
  };

  const needsPermission = !canCall && settings.target !== 'none' && settings.target !== '112';

  return (
    <Screen edges={['bottom']} keyboard>
      <ScreenTitle title="Call after SOS" subtitle="After the SOS message is sent, GuardianX counts down 5 seconds and then calls. You can cancel at any time." />

      {settings.testMode ? (
        <View style={styles.badge}>
          <Badge label="TEST MODE: calls go to the test helpline" color={colors.medium} background={colors.mediumLight} />
        </View>
      ) : null}

      <SectionLabel>After SOS, call</SectionLabel>
      <Card style={styles.card}>
        {sosCall.CALL_TARGETS.map(option => {
          const selected = option.value === settings.target;
          return (
            <Pressable key={option.value} onPress={() => choose(option.value)} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected }}>
              <FontAwesome5 name={selected ? 'dot-circle' : 'circle'} size={20} color={selected ? colors.primary : colors.textSecondary} style={styles.icon} />
              <View style={styles.flex}>
                <Text style={styles.title}>{option.label}</Text>
                <Text style={styles.text}>{option.note}</Text>
              </View>
            </Pressable>
          );
        })}
        <AppButton title="Check who would be called" icon="search" variant="soft" size="medium" onPress={() => void preview()} />
      </Card>

      {needsPermission && canCall !== null ? (
        <Card style={styles.card}>
          <Text style={styles.title}>Phone permission needed</Text>
          <Text style={styles.text}>
            Android needs your permission so GuardianX can start the call by itself after an SOS. It is used only then, never at any other time. Your
            mobile plan&apos;s call charges apply.
          </Text>
          <AppButton title="Allow phone calls" icon="phone-alt" size="medium" onPress={() => void allowCalls()} style={styles.button} />
        </Card>
      ) : null}

      <SectionLabel>Developer setting</SectionLabel>
      <Card style={styles.card}>
        <View style={styles.option}>
          <View style={styles.flex}>
            <Text style={styles.title}>TEST MODE</Text>
            <Text style={styles.text}>Every call goes to the test helpline below, never to a real helpline or police station. SMS is still real.</Text>
          </View>
          <Switch value={settings.testMode} onValueChange={changeTestMode} trackColor={{ false: colors.border, true: colors.medium }} accessibilityLabel="Test mode" />
        </View>
        {settings.testMode ? (
          <>
            <TextField icon="phone" label="Test helpline" placeholder="A teammate's phone number" keyboardType="phone-pad" value={testNumber} onChangeText={setTestNumber} error={numberError} />
            <AppButton title="Save test number" size="medium" variant="soft" onPress={saveTestNumber} />
          </>
        ) : null}
      </Card>

      {log.length ? (
        <>
          <SectionLabel>Recent calls</SectionLabel>
          <Card style={styles.card}>
            {log.slice(0, 10).map(entry => (
              <Text key={entry.id} style={styles.text}>
                {new Date(entry.time).toLocaleString()} · {entry.testMode ? 'TEST · ' : ''}
                {entry.label} · {entry.result}
              </Text>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    badge: { alignItems: 'flex-start', marginBottom: spacing.lg },
    card: { marginBottom: spacing.xl },
    option: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, marginBottom: spacing.xs },
    icon: { width: 24, marginRight: spacing.sm },
    title: { fontSize: fontSize.body, fontWeight: fontWeight.bold, color: c.text },
    text: { fontSize: fontSize.small, color: c.textSecondary, lineHeight: 20 },
    button: { marginTop: spacing.md },
  });
