import { useState } from 'react';
import { Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Screen, Card, ActionRow, ActionTile, IconButton, Badge, AppButton } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { useCurrentAddress } from '../../hooks/useCurrentAddress';
import { useRiskZones } from '../../hooks/useRiskZones';
import { zoneAt } from '../../logic/riskEngine';
import { getJourneyDisplayInfo } from '../../logic/trackingTimers';
import { formatScheduleCountdown } from '../../logic/fakeCall';
import { getListeningStatusMeta } from '../../logic/voiceSos';
import { useThemedStyles, useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, layout, radius, spacing, Palette, Shadows, riskColors } from '../../constants/theme';

export default function HomeScreen() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const {
    theme,
    toggleTheme,
    triggerSOS,
    manualSosLoading,
    checkInEndTime,
    checkInWarningActive,
    liveSharingEndTime,
    activeJourney,
    journeyRemainingMs,
    journeyLoading,
    endJourney,
    scheduledFakeCall,
    fakeCallRemainingMs,
    voiceSosEnabled,
    voiceListeningState,
    voiceConfirmSecondsLeft,
    activeSosSession,
  } = useAppContext();
  const journeyInfo = getJourneyDisplayInfo(activeJourney);
  const voiceStatus = getListeningStatusMeta(voiceListeningState);
  const { result: here, refresh: refreshLocation } = useCurrentAddress();
  const { zones } = useRiskZones();

  // Badge: the risk zone the user is standing in, from the same zone scores as the map.
  const currentZone = here !== 'loading' && here.ok ? zoneAt(here.coords, zones) : null;
  const badge =
    here === 'loading' || !here.ok || zones.length === 0
      ? null
      : currentZone
        ? { label: `${currentZone.riskLevel} risk zone`, ...riskColors[currentZone.riskLevel] }
        : { label: 'No risk zone', color: colors.safe, bg: colors.safeLight };
  const [sosScale] = useState(() => new Animated.Value(1));

  const handleInstantSOS = () => {
    if (manualSosLoading) return;
    Animated.sequence([
      Animated.timing(sosScale, { toValue: 0.8, duration: 100, useNativeDriver: true }),
      Animated.timing(sosScale, { toValue: 1, duration: 100, useNativeDriver: true }),
    ]).start();
    void triggerSOS();
  };

  // Location problems are shown on the card itself; tapping it fixes them.
  const locationText = here === 'loading' ? 'Detecting location…' : here.ok ? here.address : here.error;
  const locationHint =
    here === 'loading' || here.ok ? null : here.reason === 'error' ? 'Tap to try again' : 'Tap to open settings';
  const onLocationPress = () => {
    if (here === 'loading' || here.ok) return;
    if (here.reason === 'error') refreshLocation();
    else Linking.openSettings();
  };

  return (
    <Screen edges={[]}>
      {/* Top header */}
      <View style={styles.topHeader}>
        <View style={styles.logoRow}>
          <FontAwesome5 name="shield-alt" size={24} color={colors.primary} />
          <Text style={styles.headerTitle}>GuardianX</Text>
        </View>
        <IconButton
          icon={theme === 'dark' ? 'moon' : 'lightbulb'}
          solid={theme === 'dark'}
          variant="bordered"
          onPress={toggleTheme}
          accessibilityLabel={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        />
      </View>

      {/* Current location and the risk level of the zone the user is in */}
      <Pressable onPress={onLocationPress} disabled={!locationHint} accessibilityRole={locationHint ? 'button' : undefined}>
        <Card style={styles.statusCard}>
          <View style={styles.statusHeader}>
            <Text style={styles.statusTitle}>Current Location</Text>
            {badge ? <Badge label={badge.label} color={badge.color} background={badge.bg} /> : null}
          </View>
          <Text style={[styles.locationText, !(here !== 'loading' && here.ok) && styles.locationMuted]} numberOfLines={2}>
            {locationText}
          </Text>
          {locationHint ? <Text style={styles.locationHint}>{locationHint}</Text> : null}
        </Card>
      </Pressable>

      {/* Active-feature banners */}
      {voiceConfirmSecondsLeft !== null ? (
        <ActionRow
          tone="danger"
          icon="microphone"
          title={`Voice SOS Triggering in ${voiceConfirmSecondsLeft}s!`}
          subtitle="Tap now to cancel false alarm or send immediately"
          onPress={() => router.push('/voice-sos')}
        />
      ) : null}
      {activeSosSession ? (
        <ActionRow
          tone="danger"
          icon="shield-alt"
          title={`Emergency SOS Active (${activeSosSession.mode.toUpperCase()})`}
          subtitle="Tap to view status or mark yourself safe"
          onPress={() => router.push('/voice-sos')}
        />
      ) : null}
      {scheduledFakeCall ? (
        <ActionRow
          tone="safe"
          icon="phone-alt"
          title={`Fake Call Scheduled · ${formatScheduleCountdown(fakeCallRemainingMs)}`}
          subtitle={`From ${scheduledFakeCall.caller.name} — tap to manage or cancel`}
          onPress={() => router.push('/fake-call')}
        />
      ) : null}
      {checkInEndTime ? (
        <ActionRow
          tone={checkInWarningActive ? 'danger' : 'safe'}
          icon={checkInWarningActive ? 'exclamation-triangle' : 'stopwatch'}
          title={checkInWarningActive ? 'Safety Check-In Expiring!' : 'Safety Check-In Active'}
          subtitle={checkInWarningActive ? 'Under 30 seconds left — tap to confirm safety' : 'Tap to confirm safety or cancel timer'}
          onPress={() => router.push('/check-in')}
        />
      ) : null}
      {liveSharingEndTime ? (
        <ActionRow tone="primary" icon="broadcast-tower" title="Live Sharing Active" subtitle="Location is being broadcasted" onPress={() => router.push('/share-location')} />
      ) : null}
      {journeyInfo ? (
        <Pressable onPress={() => router.push('/journey')} accessibilityRole="button" accessibilityLabel="Active journey banner">
          <Card style={[styles.journeyBanner, journeyInfo.isOverdue && styles.journeyBannerOverdue]}>
            <View style={styles.journeyHeader}>
              <View style={styles.journeyTitleRow}>
                <FontAwesome5 name="route" size={18} color={journeyInfo.isOverdue ? colors.danger : colors.primary} style={{ marginRight: spacing.xs }} />
                <Text style={[styles.journeyTitle, journeyInfo.isOverdue && { color: colors.danger }]}>
                  Active Journey · {journeyInfo.statusLabel}
                </Text>
              </View>
              <Badge
                label={journeyInfo.isOverdue ? 'Overdue' : `${journeyInfo.durationMinutes} min`}
                color={journeyInfo.isOverdue ? colors.danger : colors.primary}
                background={journeyInfo.isOverdue ? colors.dangerLight : colors.primaryLight}
              />
            </View>
            <Text style={styles.journeyLine} numberOfLines={1}>
              From: {journeyInfo.startLocation}
            </Text>
            {journeyInfo.destination ? (
              <Text style={styles.journeyLine} numberOfLines={1}>
                To: {journeyInfo.destination}
              </Text>
            ) : null}
            <Text style={styles.journeyMeta}>
              Expected end: {journeyInfo.expectedEndFormatted}
              {!journeyInfo.isOverdue && journeyRemainingMs > 0 ? ` (${Math.ceil(journeyRemainingMs / 60000)} min left)` : ''}
            </Text>
            <AppButton
              title="End Journey"
              icon="check-circle"
              variant="danger"
              size="medium"
              loading={journeyLoading}
              onPress={() => {
                void endJourney();
              }}
              style={styles.endJourneyBtn}
            />
          </Card>
        </Pressable>
      ) : null}

      <View style={styles.tilesRow}>
        <ActionTile icon="address-book" label="Contacts" onPress={() => router.push('/contacts')} />
        <ActionTile icon="bell" label="Alerts" tone="safe" onPress={() => router.push('/alerts')} />
      </View>

      {/* SOS button */}
      <View style={styles.sosContainer}>
        <Text style={styles.sosInstruction}>
          {manualSosLoading ? 'DISPATCHING SOS...' : 'TAP INSTANTLY TO SEND SOS'}
        </Text>
        <Pressable
          onPress={handleInstantSOS}
          disabled={manualSosLoading}
          style={styles.sosPressableArea}
          accessibilityRole="button"
          accessibilityLabel="Send SOS to your trusted contacts"
        >
          <Animated.View style={[styles.sosOuterCircle, { transform: [{ scale: sosScale }] }]}>
            <View style={styles.sosInnerCircle}>
              <FontAwesome5 name="shield-alt" size={48} color={colors.white} />
              <Text style={styles.sosText}>{manualSosLoading ? '...' : 'SOS'}</Text>
            </View>
          </Animated.View>
        </Pressable>
      </View>

      <ActionRow icon="hospital" title="Nearby Emergency Services" subtitle="Police stations, hospitals & fire stations" onPress={() => router.push('/nearby-services')} />
      <ActionRow icon="phone-alt" title="Simulate Fake Call" onPress={() => router.push('/fake-call')} />
      <ActionRow
        icon="microphone"
        title="Voice-Activated SOS"
        subtitle={voiceSosEnabled ? voiceStatus.label : 'Configure voice phrase & permissions'}
        onPress={() => router.push('/voice-sos')}
      />
      <ActionRow icon="stopwatch" title="Safety Check-In Timer" onPress={() => router.push('/check-in')} />
      <ActionRow icon="broadcast-tower" title="Share Live Location" onPress={() => router.push('/share-location')} />
      <ActionRow icon="route" title="Journey Monitoring" onPress={() => router.push('/journey')} />
      <ActionRow icon="flag" title="Report Safety Incident" subtitle="Log hazards or unsafe areas" onPress={() => router.push('/report-incident')} />
      <ActionRow icon="users" title="Create / Manage Group" onPress={() => router.push('/(tabs)/group')} />
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    topHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xl },
    logoRow: { flexDirection: 'row', alignItems: 'center' },
    headerTitle: { fontSize: fontSize.heading, fontWeight: fontWeight.black, color: c.text, marginLeft: spacing.xs, letterSpacing: 0.5 },
    statusCard: { marginBottom: spacing.lg },
    statusHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
    statusTitle: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      fontWeight: fontWeight.bold,
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    locationText: { fontSize: fontSize.heading, fontWeight: fontWeight.heavy, color: c.primary },
    locationMuted: { fontSize: fontSize.large, color: c.textSecondary },
    locationHint: { fontSize: fontSize.small, color: c.primary, fontWeight: fontWeight.semibold, marginTop: spacing.xs },
    tilesRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.xxl },
    sosContainer: { alignItems: 'center', marginTop: spacing.xs, marginBottom: spacing.xxxl },
    sosInstruction: { fontSize: fontSize.small, color: c.textSecondary, fontWeight: fontWeight.bold, letterSpacing: 1.5, marginBottom: spacing.lg },
    sosPressableArea: { width: 200, height: 200, minWidth: layout.minTouch, justifyContent: 'center', alignItems: 'center' },
    sosOuterCircle: { width: 180, height: 180, borderRadius: 90, backgroundColor: c.dangerLight, justifyContent: 'center', alignItems: 'center' },
    sosInnerCircle: {
      width: 150,
      height: 150,
      borderRadius: 75,
      backgroundColor: c.danger,
      justifyContent: 'center',
      alignItems: 'center',
      overflow: 'hidden',
      ...s.dangerGlow,
    },
    sosText: { color: c.white, fontSize: fontSize.title, fontWeight: fontWeight.black, marginTop: spacing.xs, letterSpacing: 2 },
    journeyBanner: {
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: c.primary,
      backgroundColor: c.primaryLight,
      padding: spacing.lg,
    },
    journeyBannerOverdue: {
      borderColor: c.danger,
      backgroundColor: c.dangerLight,
    },
    journeyHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.xs,
      marginBottom: spacing.xs,
    },
    journeyTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    journeyTitle: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    journeyLine: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.text,
      marginTop: 2,
    },
    journeyMeta: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: spacing.xxs,
      marginBottom: spacing.sm,
    },
    endJourneyBtn: {
      borderRadius: radius.md,
    },
   });
