import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel, TextField } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { getJourneyDisplayInfo, JOURNEY_DURATIONS } from '../logic/trackingTimers';
import { getCurrentLocation } from '../services/locationService';
import { LatLng } from '../types';
import { fontSize, fontWeight, Palette, radius, Shadows, spacing } from '../constants/theme';

export default function JourneyScreen() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const {
    activeJourney,
    journeyLoading,
    startJourney,
    extendJourney,
    endJourney,
    syncJourneyStatus,
  } = useAppContext();

  const [startLocation, setStartLocation] = useState('');
  const [destination, setDestination] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [startCoords, setStartCoords] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      void syncJourneyStatus();
    }, [syncJourneyStatus])
  );

  useEffect(() => {
    if (!activeJourney) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [activeJourney]);

  const detectStartLocation = useCallback(async () => {
    setLocating(true);
    const res = await getCurrentLocation();
    setLocating(false);
    if (res.ok) {
      setStartCoords(res.coords);
      setStartLocation(prev => prev.trim() || res.address);
    }
  }, []);

  useEffect(() => {
    if (activeJourney) return;
    let cancelled = false;
    getCurrentLocation().then(res => {
      if (cancelled || !res.ok) return;
      setStartCoords(res.coords);
      setStartLocation(prev => prev.trim() || res.address);
    });
    return () => {
      cancelled = true;
    };
  }, [activeJourney]);

  const handleStart = async () => {
    const startName = startLocation.trim() || 'Current Location';
    const res = await startJourney({
      startLocationName: startName,
      destinationName: destination.trim() || undefined,
      durationMinutes,
      coords: startCoords,
    });
    if (!res.ok) {
      Alert.alert('Could Not Start Journey', res.error);
      return;
    }
    setDestination('');
    router.push('/(tabs)');
  };

  const handleExtend = async () => {
    const res = await extendJourney(10);
    if (!res.ok) Alert.alert('Could Not Extend Journey', res.error);
  };

  const handleEnd = async () => {
    const res = await endJourney();
    if (!res.ok) Alert.alert('Could Not End Journey', res.error);
    else Alert.alert('Journey Completed', 'Glad you arrived safely! Journey monitoring has stopped.');
  };

  const info = getJourneyDisplayInfo(activeJourney, now);

  return (
    <Screen edges={['bottom']} keyboard>
      <ScreenTitle
        title="Journey Monitoring"
        subtitle="Track your trip with an expected arrival timer. Keep your active journey status visible until you safely end your trip."
      />

      {info ? (
        <Card style={[styles.activeCard, info.isOverdue && styles.overdueCard]}>
          <View style={styles.headerRow}>
            <Badge
              label={`Status: ${info.statusLabel}`}
              color={info.isOverdue ? colors.danger : colors.safe}
              background={info.isOverdue ? colors.dangerLight : colors.safeLight}
            />
            <Text style={styles.durationText}>{info.durationMinutes} min trip</Text>
          </View>

          <Text style={[styles.countdown, info.isOverdue && { color: colors.danger }]}>
            {info.isOverdue ? 'Time Elapsed' : info.remainingFormatted}
          </Text>
          <Text style={styles.endTimeLabel}>
            Expected end time: {info.expectedEndFormatted}
          </Text>

          <View style={styles.detailsBox}>
            <DetailRow icon="map-marker-alt" label="Starting Location" value={info.startLocation} />
            {info.destination ? (
              <DetailRow icon="flag-checkered" label="Destination" value={info.destination} />
            ) : null}
            <DetailRow icon="clock" label="Expected Duration" value={`${info.durationMinutes} minutes (ends ${info.expectedEndFormatted})`} />
          </View>

          <AppButton
            title="Extend +10 Minutes"
            icon="plus-circle"
            variant="soft"
            size="medium"
            loading={journeyLoading}
            onPress={handleExtend}
            style={styles.actionBtn}
          />
          <AppButton
            title="End Journey (Arrived Safely)"
            icon="check-circle"
            variant="danger"
            size="medium"
            loading={journeyLoading}
            onPress={handleEnd}
            style={styles.endBtn}
          />
        </Card>
      ) : (
        <View>
          <TextField
            icon="map-marker-alt"
            label="Starting Location"
            placeholder={locating ? 'Detecting your current location...' : 'e.g. Campus Main Gate'}
            value={startLocation}
            onChangeText={setStartLocation}
          />
          <AppButton
            title={locating ? 'Detecting GPS...' : 'Use Current GPS Location'}
            icon="crosshairs"
            variant="soft"
            size="medium"
            loading={locating}
            onPress={() => {
              setStartLocation('');
              void detectStartLocation();
            }}
            style={styles.gpsBtn}
          />

          <TextField
            icon="flag-checkered"
            label="Destination (Optional)"
            placeholder="e.g. Hostel 3 or Home"
            value={destination}
            onChangeText={setDestination}
          />

          <SectionLabel style={{ marginTop: spacing.xs }}>Expected Duration</SectionLabel>
          <View style={styles.durationGrid}>
            {JOURNEY_DURATIONS.map(mins => {
              const selected = durationMinutes === mins;
              return (
                <Pressable
                  key={mins}
                  onPress={() => setDurationMinutes(mins)}
                  style={[styles.durationChip, selected && styles.durationChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.durationChipText, selected && { color: colors.white }]}>{mins} min</Text>
                </Pressable>
              );
            })}
          </View>

          <AppButton
            title="Start Journey"
            icon="route"
            loading={journeyLoading}
            onPress={handleStart}
          />
        </View>
      )}
    </Screen>
  );
}

function DetailRow({ icon, label, value }: { icon: 'map-marker-alt' | 'flag-checkered' | 'clock'; label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View style={styles.detailRow}>
      <FontAwesome5 name={icon} size={14} color={colors.primary} style={styles.detailIcon} />
      <View style={{ flex: 1 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue}>{value}</Text>
      </View>
    </View>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    activeCard: {
      padding: spacing.xl,
      marginTop: spacing.xs,
    },
    overdueCard: {
      borderWidth: 2,
      borderColor: c.danger,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    durationText: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.textSecondary,
    },
    countdown: {
      fontSize: fontSize.timer,
      fontWeight: fontWeight.black,
      color: c.primary,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    endTimeLabel: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      textAlign: 'center',
      marginTop: spacing.xxs,
      marginBottom: spacing.lg,
    },
    detailsBox: {
      backgroundColor: c.background,
      borderRadius: radius.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: c.border,
      gap: spacing.sm,
      marginBottom: spacing.xl,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    detailIcon: {
      width: 22,
      marginTop: 2,
    },
    detailLabel: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      fontWeight: fontWeight.semibold,
    },
    detailValue: {
      fontSize: fontSize.body,
      color: c.text,
      fontWeight: fontWeight.semibold,
      marginTop: 2,
    },
    actionBtn: {
      width: '100%',
      marginBottom: spacing.sm,
    },
    endBtn: {
      width: '100%',
    },
    gpsBtn: {
      marginBottom: spacing.lg,
    },
    durationGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginBottom: spacing.xxl,
    },
    durationChip: {
      flexGrow: 1,
      minWidth: '45%',
      backgroundColor: c.card,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: c.border,
      ...s.subtle,
    },
    durationChipActive: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    durationChipText: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
  });

