import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppButton, Card, Screen, ScreenTitle, SectionLabel } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { CHECK_IN_DURATIONS, CHECK_IN_WARNING_THRESHOLD_MS, formatCountdown, getRemainingMs } from '../logic/trackingTimers';
import { fontSize, fontWeight, Palette, radius, Shadows, spacing } from '../constants/theme';

export default function CheckInScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const { checkInEndTime, checkInWarningActive, startCheckIn, confirmCheckIn, cancelCheckIn } = useAppContext();
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!checkInEndTime) return;
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => clearInterval(interval);
  }, [checkInEndTime]);

  const timeLeft = getRemainingMs(checkInEndTime, now);

  const handleStart = (minutes: number) => {
    startCheckIn(minutes);
  };

  const isWarning = Boolean(
    checkInEndTime && (checkInWarningActive || (timeLeft > 0 && timeLeft <= CHECK_IN_WARNING_THRESHOLD_MS))
  );

  return (
    <Screen edges={['bottom']}>
      <ScreenTitle
        title="Safety Check-In"
        subtitle="Set a timer. You will receive a warning at 30 seconds remaining. If you do not confirm your safety or cancel before expiry, an SOS alert with your latest location will be sent automatically."
      />

      {checkInEndTime ? (
        <Card style={[styles.activeTimerContainer, isWarning && styles.warningCard]}>
          {isWarning ? (
            <View style={styles.warningBanner}>
              <FontAwesome5 name="exclamation-triangle" size={18} color={colors.danger} style={{ marginRight: spacing.xs }} />
              <Text style={styles.warningBannerText}>
                30 seconds or less remaining! Confirm you are safe or SOS will trigger automatically.
              </Text>
            </View>
          ) : null}

          <FontAwesome5
            name={isWarning ? 'exclamation-circle' : 'clock'}
            size={48}
            color={isWarning ? colors.danger : colors.safe}
            style={{ marginBottom: spacing.md }}
          />
          <Text style={[styles.timerLabel, isWarning && { color: colors.danger }]}>
            {isWarning ? 'Confirm Safety Immediately' : 'Time Remaining'}
          </Text>
          <Text style={[styles.timerText, isWarning && { color: colors.danger }]}>
            {formatCountdown(timeLeft)}
          </Text>

          <AppButton
            title="I'm Safe — Confirm Check-In"
            icon="check-circle"
            size="medium"
            onPress={confirmCheckIn}
            style={styles.confirmButton}
          />
          <AppButton
            title="Cancel Timer"
            icon="times-circle"
            variant="outlineDanger"
            size="medium"
            onPress={cancelCheckIn}
            style={styles.cancelButton}
          />
        </Card>
      ) : (
        <View style={styles.optionsContainer}>
          <SectionLabel>Select Duration</SectionLabel>

          {CHECK_IN_DURATIONS.map(minutes => (
            <Pressable
              key={minutes}
              style={({ pressed }) => [styles.optionButton, pressed && { opacity: 0.85 }]}
              onPress={() => handleStart(minutes)}
              accessibilityRole="button"
              accessibilityLabel={`Start ${minutes} minute safety check-in timer`}
            >
              <FontAwesome5 name="stopwatch" size={24} color={colors.primary} style={styles.icon} />
              <Text style={styles.optionText}>{minutes} Minutes</Text>
              <FontAwesome5 name="chevron-right" size={16} color={colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    activeTimerContainer: {
      alignItems: 'center',
      padding: spacing.xxl,
      marginTop: spacing.md,
    },
    warningCard: {
      borderWidth: 2,
      borderColor: c.danger,
      backgroundColor: c.card,
    },
    warningBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.dangerLight,
      borderRadius: radius.md,
      padding: spacing.sm,
      marginBottom: spacing.lg,
      width: '100%',
    },
    warningBannerText: {
      flex: 1,
      color: c.danger,
      fontSize: fontSize.small,
      fontWeight: fontWeight.bold,
      lineHeight: 20,
    },
    timerLabel: {
      fontSize: fontSize.body,
      color: c.textSecondary,
      fontWeight: fontWeight.semibold,
      marginBottom: spacing.xs,
    },
    timerText: {
      fontSize: 64,
      fontWeight: fontWeight.black,
      color: c.primary,
      marginBottom: spacing.xxl,
      fontVariant: ['tabular-nums'],
    },
    confirmButton: {
      width: '100%',
      marginBottom: spacing.sm,
    },
    cancelButton: {
      width: '100%',
    },
    optionsContainer: {
      marginTop: spacing.md,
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
