import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppButton, Card, Screen, ScreenTitle, SectionLabel } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { formatCountdown, getRemainingMs, LIVE_SHARE_DURATIONS, LiveShareDuration } from '../logic/trackingTimers';
import { fontSize, fontWeight, Palette, radius, Shadows, spacing } from '../constants/theme';

const DURATION_OPTIONS: { minutes: LiveShareDuration; label: string; icon: 'clock' | 'hourglass-half' | 'hourglass-end' }[] = [
  { minutes: LIVE_SHARE_DURATIONS[0], label: '15 Minutes', icon: 'clock' },
  { minutes: LIVE_SHARE_DURATIONS[1], label: '30 Minutes', icon: 'hourglass-half' },
  { minutes: LIVE_SHARE_DURATIONS[2], label: '60 Minutes', icon: 'hourglass-end' },
];

export default function ShareLocationScreen() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const {
    liveSharingEndTime,
    liveSharingLink,
    liveSharingCoords,
    liveSharingLoading,
    startLiveSharing,
    stopLiveSharing,
  } = useAppContext();

  const [now, setNow] = useState<number>(() => Date.now());
  const [startingMinutes, setStartingMinutes] = useState<LiveShareDuration | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!liveSharingEndTime) return;
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [liveSharingEndTime]);

  const timeLeft = getRemainingMs(liveSharingEndTime, now);

  const handleStart = async (minutes: LiveShareDuration) => {
    if (liveSharingLoading || startingMinutes !== null) return;
    setStartingMinutes(minutes);
    const result = await startLiveSharing(minutes);
    setStartingMinutes(null);

    if (!result.ok) return;

    try {
      await Share.share({
        message: `Track my live location for the next ${minutes} minutes: ${result.data.trackingUrl}`,
      });
      router.push('/(tabs)');
    } catch (error: any) {
      Alert.alert('Share Error', error?.message || 'Could not open share sheet, but live location sharing is active.');
    }
  };

  const handleShareLinkAgain = async () => {
    if (!liveSharingLink) return;
    try {
      await Share.share({
        message: `Track my live location: ${liveSharingLink}`,
      });
    } catch (error: any) {
      Alert.alert('Share Error', error?.message || 'Could not share tracking link.');
    }
  };

  const handleStop = async () => {
    setStopping(true);
    await stopLiveSharing();
    setStopping(false);
  };

  const isActive = Boolean(liveSharingEndTime && liveSharingLink && timeLeft > 0);

  return (
    <Screen edges={['bottom']}>
      <ScreenTitle
        title="Live Location Sharing"
        subtitle="Generate a secure tracking link that transmits your real-time GPS coordinates. The session automatically expires when the timer runs out."
      />

      {isActive ? (
        <Card style={styles.activeContainer}>
          <FontAwesome5 name="broadcast-tower" size={48} color={colors.primary} style={{ marginBottom: spacing.md }} />
          <Text style={styles.activeLabel}>Live Sharing is Active</Text>
          <Text style={styles.timerText}>{formatCountdown(timeLeft)}</Text>

          {liveSharingCoords ? (
            <View style={styles.coordsBox}>
              <Text style={styles.coordsTitle}>Latest GPS Coordinates</Text>
              <Text style={styles.coordsText}>
                {liveSharingCoords.latitude.toFixed(5)}, {liveSharingCoords.longitude.toFixed(5)}
              </Text>
              <Text style={styles.coordsTime}>
                Updated {new Date(liveSharingCoords.updatedAt).toLocaleTimeString()}
              </Text>
            </View>
          ) : null}

          <View style={styles.linkBox}>
            <Text style={styles.linkText} numberOfLines={2}>
              {liveSharingLink}
            </Text>
          </View>

          <AppButton
            title="Share Tracking Link"
            icon="share-alt"
            size="medium"
            onPress={handleShareLinkAgain}
            style={styles.actionBtn}
          />
          <AppButton
            title="Stop Sharing"
            icon="stop-circle"
            variant="danger"
            size="medium"
            loading={stopping}
            onPress={handleStop}
            style={styles.stopBtn}
          />
        </Card>
      ) : (
        <View style={styles.optionsContainer}>
          <SectionLabel>Select Duration</SectionLabel>

          {DURATION_OPTIONS.map(opt => {
            const busy = startingMinutes === opt.minutes || liveSharingLoading;
            return (
              <Pressable
                key={opt.minutes}
                style={({ pressed }) => [styles.optionButton, pressed && { opacity: 0.85 }]}
                onPress={() => handleStart(opt.minutes)}
                disabled={liveSharingLoading || startingMinutes !== null}
                accessibilityRole="button"
                accessibilityLabel={`Share live location for ${opt.label}`}
              >
                <FontAwesome5 name={opt.icon} size={24} color={colors.primary} style={styles.icon} />
                <Text style={styles.optionText}>{opt.label}</Text>
                {busy && startingMinutes === opt.minutes ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <FontAwesome5 name="share-alt" size={16} color={colors.textSecondary} />
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    activeContainer: {
      alignItems: 'center',
      padding: spacing.xxl,
      marginTop: spacing.xs,
    },
    activeLabel: {
      fontSize: fontSize.large,
      color: c.primary,
      fontWeight: fontWeight.bold,
      marginBottom: spacing.xs,
    },
    timerText: {
      fontSize: fontSize.timer,
      fontWeight: fontWeight.black,
      color: c.primary,
      marginBottom: spacing.lg,
      fontVariant: ['tabular-nums'],
    },
    coordsBox: {
      width: '100%',
      backgroundColor: c.safeLight,
      borderRadius: radius.md,
      padding: spacing.sm,
      marginBottom: spacing.md,
      alignItems: 'center',
    },
    coordsTitle: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.bold,
      color: c.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    coordsText: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    coordsTime: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 2,
    },
    linkBox: {
      backgroundColor: c.background,
      padding: spacing.sm,
      borderRadius: radius.sm,
      width: '100%',
      marginBottom: spacing.xl,
      borderWidth: 1,
      borderColor: c.border,
    },
    linkText: {
      color: c.textSecondary,
      textAlign: 'center',
      fontSize: fontSize.small,
    },
    actionBtn: {
      width: '100%',
      marginBottom: spacing.sm,
    },
    stopBtn: {
      width: '100%',
    },
    optionsContainer: {
      marginTop: spacing.xs,
    },
    optionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      padding: spacing.xl,
      borderRadius: radius.lg,
      marginBottom: spacing.md,
      ...s.card,
    },
    icon: {
      width: 36,
    },
    optionText: {
      flex: 1,
      fontSize: fontSize.large,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
  });
