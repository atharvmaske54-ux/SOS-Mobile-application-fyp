import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, StyleSheet, Switch, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel, TextField } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { DEFAULT_VOICE_SOS_PHRASE, getListeningStatusMeta } from '../logic/voiceSos';
import * as permissionsService from '../services/permissionsService';
import * as voiceRecognitionService from '../services/voiceRecognitionService';
import { fontSize, fontWeight, Palette, radius, Shadows, spacing } from '../constants/theme';

export default function VoiceSosScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const {
    contacts,
    voiceSosEnabled,
    voiceSosPhrase,
    voiceListeningState,
    voiceLastTranscript,
    voiceError,
    voiceConfirmSecondsLeft,
    activeSosSession,
    voiceSosLoading,
    setVoiceSosEnabled,
    updateVoiceSosPhrase,
    restartVoiceListening,
    simulateVoicePhraseTest,
    confirmVoiceSosNow,
    cancelVoiceSosCountdown,
    resolveActiveSosSession,
  } = useAppContext();

  const [phraseDraft, setPhraseDraft] = useState<string | null>(null);
  const [phraseError, setPhraseError] = useState<string | null>(null);
  const [testPhraseInput, setTestPhraseInput] = useState(voiceSosPhrase);
  const [testResult, setTestResult] = useState<{ matched: boolean; transcript: string } | null>(null);
  const [micGranted, setMicGranted] = useState(false);

  const displayedPhraseDraft = phraseDraft ?? voiceSosPhrase;
  const availability = voiceRecognitionService.getSpeechRecognitionAvailability();
  const statusMeta = getListeningStatusMeta(voiceListeningState);

  const refreshMicPermission = useCallback(() => {
    void permissionsService.getPermission('microphone').then(mic => setMicGranted(mic.granted));
  }, []);

  useEffect(() => {
    let active = true;
    void permissionsService.getPermission('microphone').then(mic => {
      if (active) setMicGranted(mic.granted);
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void permissionsService.getPermission('microphone').then(mic => {
          if (active) setMicGranted(mic.granted);
        });
      }
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const badgeColors = {
    safe: { fg: colors.safe, bg: colors.safeLight },
    primary: { fg: colors.primary, bg: colors.primaryLight },
    medium: { fg: colors.medium, bg: colors.mediumLight },
    danger: { fg: colors.danger, bg: colors.dangerLight },
    muted: { fg: colors.textSecondary, bg: colors.border },
  }[statusMeta.tone];

  const handleToggleEnabled = async (next: boolean) => {
    if (next && availability.available && !micGranted) {
      const current = await permissionsService.getPermission('microphone');
      if (current.canAskAgain) {
        const perm = await permissionsService.requestOrOpenSettings('microphone');
        setMicGranted(perm.granted);
      }
    }
    await setVoiceSosEnabled(next);
    refreshMicPermission();
  };

  const handleSavePhrase = async () => {
    setPhraseError(null);
    const res = await updateVoiceSosPhrase(displayedPhraseDraft);
    if (!res.ok) {
      setPhraseError(res.error);
      return;
    }
    setPhraseDraft(null);
    setTestPhraseInput(res.data);
    Alert.alert('Activation Phrase Saved', `Voice SOS will listen for: "${res.data}"`);
  };

  const handleResetPhrase = async () => {
    setPhraseError(null);
    const res = await updateVoiceSosPhrase(DEFAULT_VOICE_SOS_PHRASE);
    if (res.ok) {
      setPhraseDraft(null);
      setTestPhraseInput(res.data);
    }
  };

  const handleTestRecognition = () => {
    const sample = testPhraseInput.trim();
    if (!sample) {
      Alert.alert('Enter a Test Phrase', 'Type a spoken phrase to test recognition matching without sending an SOS.');
      return;
    }
    const outcome = simulateVoicePhraseTest(sample);
    setTestResult({ matched: outcome.matched, transcript: outcome.normalizedTranscript });
  };

  const handleResolveSos = async () => {
    const res = await resolveActiveSosSession('User confirmed safe from Voice SOS screen');
    if (!res.ok) {
      Alert.alert('Could Not Resolve SOS', res.error);
    } else {
      Alert.alert('SOS Resolved', 'Your emergency SOS session has been marked as resolved.');
    }
  };

  return (
    <Screen edges={['bottom']} keyboard>
      <ScreenTitle
        title="Voice-Activated SOS"
        subtitle="Trigger emergency SOS hands-free by speaking your configured activation phrase while GuardianX is open in the foreground."
      />

      {/* Emergency confirmation grace countdown */}
      {voiceConfirmSecondsLeft !== null ? (
        <Card style={styles.confirmCard}>
          <View style={styles.confirmHeader}>
            <FontAwesome5 name="exclamation-triangle" size={22} color={colors.danger} style={{ marginRight: spacing.sm }} />
            <Text style={styles.confirmTitle}>Voice Phrase Detected!</Text>
          </View>
          <Text style={styles.confirmCountdown}>Dispatching SOS in {voiceConfirmSecondsLeft}s</Text>
          <Text style={styles.confirmSub}>
            Cancel immediately if this was an accidental trigger, or tap Send Now to alert your {contacts.length} emergency contact(s) right away.
          </Text>
          <AppButton
            title="Cancel — False Alarm"
            icon="times-circle"
            variant="outlineDanger"
            size="medium"
            onPress={cancelVoiceSosCountdown}
            style={{ marginBottom: spacing.sm }}
          />
          <AppButton
            title="Send SOS Now"
            icon="shield-alt"
            variant="danger"
            size="medium"
            loading={voiceSosLoading}
            onPress={() => void confirmVoiceSosNow()}
          />
        </Card>
      ) : null}

      {/* Active SOS Session Status Card */}
      {activeSosSession ? (
        <Card style={styles.activeSosCard}>
          <View style={styles.rowBetween}>
            <Badge label={`Active SOS · ${activeSosSession.mode.toUpperCase()}`} color={colors.danger} background={colors.dangerLight} />
            <Text style={styles.sosIdText}>{activeSosSession.id}</Text>
          </View>
          <Text style={styles.activeSosLocation}>{activeSosSession.locationAddress}</Text>
          <Text style={styles.activeSosMeta}>
            Triggered at {new Date(activeSosSession.triggeredAt).toLocaleTimeString()} ·{' '}
            {activeSosSession.contactsNotified?.length ?? 0} contact(s) recorded
          </Text>
          <AppButton
            title="I'm Safe — Resolve SOS"
            icon="check-circle"
            variant="danger"
            size="medium"
            loading={voiceSosLoading}
            onPress={() => void handleResolveSos()}
          />
        </Card>
      ) : null}

      {/* Enable/Disable & Listening State */}
      <Card style={styles.statusCard}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, marginRight: spacing.md }}>
            <Text style={styles.cardHeading}>Enable Voice SOS</Text>
            <Text style={styles.cardSub}>Listens in foreground only when enabled</Text>
          </View>
          <Switch
            value={voiceSosEnabled}
            onValueChange={val => void handleToggleEnabled(val)}
            trackColor={{ false: colors.border, true: colors.safe }}
            accessibilityLabel="Enable Voice-Activated SOS"
          />
        </View>

        <View style={styles.statusDivider} />

        <View style={styles.statusBadgeRow}>
          <Badge label={statusMeta.label} color={badgeColors.fg} background={badgeColors.bg} />
        </View>
        <Text style={styles.statusDetail}>{statusMeta.detail}</Text>

        {voiceLastTranscript ? (
          <View style={styles.transcriptBox}>
            <Text style={styles.transcriptLabel}>Last Recognized Input</Text>
            <Text style={styles.transcriptValue}>&ldquo;{voiceLastTranscript}&rdquo;</Text>
          </View>
        ) : null}

        {voiceError ? <Text style={styles.errorText}>{voiceError}</Text> : null}

        {voiceSosEnabled && availability.available ? (
          <AppButton
            title="Restart Foreground Listening"
            icon="microphone"
            variant="soft"
            size="medium"
            onPress={() => void restartVoiceListening()}
            style={{ marginTop: spacing.md }}
          />
        ) : null}
      </Card>

      {/* Microphone & Speech Service Status */}
      <SectionLabel>Permissions &amp; Platform State</SectionLabel>
      <Card style={styles.permCard}>
        <View style={styles.permRow}>
          <FontAwesome5 name="microphone" size={18} color={micGranted ? colors.safe : colors.danger} style={styles.permIcon} />
          <View style={{ flex: 1 }}>
            <Text style={styles.permTitle}>Microphone Permission</Text>
            <Text style={styles.permSub}>
              {micGranted
                ? 'Granted — speech is processed only while Voice SOS is explicitly enabled.'
                : 'Not granted — tap below to allow microphone access.'}
            </Text>
          </View>
          <Badge
            label={micGranted ? 'Granted' : 'Required'}
            color={micGranted ? colors.safe : colors.danger}
            background={micGranted ? colors.safeLight : colors.dangerLight}
          />
        </View>

        {!micGranted ? (
          <AppButton
            title="Grant Microphone Permission"
            icon="microphone"
            variant="soft"
            size="medium"
            onPress={() =>
              void permissionsService.requestOrOpenSettings('microphone').then(() => refreshMicPermission())
            }
            style={{ marginTop: spacing.sm }}
          />
        ) : null}

        <View style={styles.statusDivider} />

        <View style={styles.permRow}>
          <FontAwesome5
            name="assistive-listening-systems"
            size={18}
            color={availability.available ? colors.safe : colors.medium}
            style={styles.permIcon}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.permTitle}>Speech Recognition Engine</Text>
            <Text style={styles.permSub}>
              {availability.available
                ? 'Available for foreground listening on this device.'
                : availability.reason}
            </Text>
          </View>
        </View>

        <View style={styles.platformNotes}>
          <Text style={styles.platformNoteText}>
            • Foreground Listening: Supported while GuardianX is open and active.{'\n'}
            • Background Listening: Not supported when the app is closed or suspended by Android/iOS battery restrictions.{'\n'}
            • Privacy: GuardianX does not record or upload continuous audio in the background.
          </Text>
        </View>

        {!micGranted ? (
          <AppButton
            title="Open Device Settings"
            icon="cog"
            variant="secondary"
            size="medium"
            onPress={() => void Linking.openSettings()}
            style={{ marginTop: spacing.sm }}
          />
        ) : null}
      </Card>

      {/* Activation Phrase Configuration */}
      <SectionLabel>Activation Phrase</SectionLabel>
      <Card style={styles.phraseCard}>
        <Text style={styles.currentPhraseLabel}>Current Phrase</Text>
        <Text style={styles.currentPhraseValue}>&ldquo;{voiceSosPhrase}&rdquo;</Text>

        <TextField
          icon="comment-dots"
          label="Custom Activation Phrase"
          placeholder="e.g. help me guardian"
          value={displayedPhraseDraft}
          onChangeText={text => {
            setPhraseDraft(text);
            setPhraseError(null);
          }}
          error={phraseError ?? undefined}
          maxLength={60}
        />

        <View style={styles.phraseButtonsRow}>
          <AppButton
            title="Save Phrase"
            icon="save"
            size="medium"
            onPress={() => void handleSavePhrase()}
            style={{ flex: 1 }}
          />
          <AppButton
            title="Reset Default"
            variant="soft"
            size="medium"
            onPress={() => void handleResetPhrase()}
          />
        </View>
      </Card>

      {/* Safe Test Recognition Mode */}
      <SectionLabel>Test Recognition (No SOS Sent)</SectionLabel>
      <Card style={styles.testCard}>
        <Text style={styles.testIntro}>
          Verify that your phrase matcher recognizes spoken text accurately without contacting emergency contacts or creating an SOS session.
        </Text>

        <TextField
          icon="vial"
          label="Test Spoken Transcript"
          placeholder="Type what you would say aloud..."
          value={testPhraseInput}
          onChangeText={setTestPhraseInput}
        />

        <AppButton
          title="Test Phrase Match"
          icon="check"
          variant="soft"
          size="medium"
          onPress={handleTestRecognition}
        />

        {testResult ? (
          <View
            style={[
              styles.testOutcomeBox,
              {
                backgroundColor: testResult.matched ? colors.safeLight : colors.dangerLight,
                borderColor: testResult.matched ? colors.safe : colors.danger,
              },
            ]}
          >
            <Text style={[styles.testOutcomeTitle, { color: testResult.matched ? colors.safe : colors.danger }]}>
              {testResult.matched
                ? 'Match Confirmed! (Test Only — No SOS Sent)'
                : 'No Match — Phrase Not Detected'}
            </Text>
            <Text style={styles.testOutcomeMeta}>
              Normalized input: &ldquo;{testResult.transcript}&rdquo; vs configured &ldquo;{voiceSosPhrase}&rdquo;
            </Text>
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    confirmCard: {
      marginBottom: spacing.xl,
      borderWidth: 2,
      borderColor: c.danger,
      backgroundColor: c.card,
    },
    confirmHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.xs,
    },
    confirmTitle: {
      fontSize: fontSize.title,
      fontWeight: fontWeight.bold,
      color: c.danger,
    },
    confirmCountdown: {
      fontSize: fontSize.h1,
      fontWeight: fontWeight.black,
      color: c.danger,
      marginBottom: spacing.xs,
      fontVariant: ['tabular-nums'],
    },
    confirmSub: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      lineHeight: 20,
      marginBottom: spacing.lg,
    },
    activeSosCard: {
      marginBottom: spacing.xl,
      borderWidth: 1.5,
      borderColor: c.danger,
    },
    sosIdText: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      fontFamily: 'monospace',
    },
    activeSosLocation: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
      marginTop: spacing.sm,
    },
    activeSosMeta: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 4,
      marginBottom: spacing.md,
    },
    statusCard: {
      marginBottom: spacing.xl,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    cardHeading: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    cardSub: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 2,
    },
    statusDivider: {
      height: 1,
      backgroundColor: c.border,
      marginVertical: spacing.md,
    },
    statusBadgeRow: {
      flexDirection: 'row',
      marginBottom: spacing.xs,
    },
    statusDetail: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      lineHeight: 20,
    },
    transcriptBox: {
      marginTop: spacing.md,
      backgroundColor: c.background,
      borderRadius: radius.md,
      padding: spacing.sm,
      borderWidth: 1,
      borderColor: c.border,
    },
    transcriptLabel: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.bold,
      color: c.textSecondary,
    },
    transcriptValue: {
      fontSize: fontSize.body,
      color: c.text,
      marginTop: 2,
    },
    errorText: {
      fontSize: fontSize.small,
      color: c.danger,
      fontWeight: fontWeight.semibold,
      marginTop: spacing.sm,
    },
    permCard: {
      marginBottom: spacing.xl,
    },
    permRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    permIcon: {
      width: 24,
      textAlign: 'center',
    },
    permTitle: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    permSub: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 2,
      lineHeight: 18,
    },
    platformNotes: {
      marginTop: spacing.md,
      padding: spacing.sm,
      backgroundColor: c.background,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    platformNoteText: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      lineHeight: 19,
    },
    phraseCard: {
      marginBottom: spacing.xl,
    },
    currentPhraseLabel: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.bold,
      color: c.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    currentPhraseValue: {
      fontSize: fontSize.title,
      fontWeight: fontWeight.bold,
      color: c.primary,
      marginTop: 2,
      marginBottom: spacing.md,
    },
    phraseButtonsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    testCard: {
      marginBottom: spacing.xl,
      ...s.card,
    },
    testIntro: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      lineHeight: 20,
      marginBottom: spacing.md,
    },
    testOutcomeBox: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
    },
    testOutcomeTitle: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
    },
    testOutcomeMeta: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 4,
    },
  });
