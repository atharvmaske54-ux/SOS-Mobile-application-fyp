import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel, TextField } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import {
  buildCustomCaller,
  DEFAULT_FAKE_CALL_PRESETS,
  FAKE_CALL_CATEGORIES,
  FAKE_CALL_DELAYS,
  formatScheduleCountdown,
  getCallerInitials,
} from '../logic/fakeCall';
import * as fakeCallService from '../services/fakeCallService';
import { FakeCallCaller, FakeCallCategory } from '../types';
import { fontSize, fontWeight, layout, Palette, radius, Shadows, spacing } from '../constants/theme';

const CUSTOM_CATEGORIES: FakeCallCategory[] = ['Family', 'Friend', 'Campus Security', 'Custom'];

export default function FakeCallSetupScreen() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const {
    scheduledFakeCall,
    fakeCallRemainingMs,
    triggerFakeCallNow,
    scheduleFakeCall,
    cancelScheduledFakeCall,
  } = useAppContext();

  const [presets, setPresets] = useState<FakeCallCaller[]>(DEFAULT_FAKE_CALL_PRESETS);
  const [selectedCategory, setSelectedCategory] = useState<'All' | FakeCallCategory>('All');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(DEFAULT_FAKE_CALL_PRESETS[0].id);
  const [customName, setCustomName] = useState(DEFAULT_FAKE_CALL_PRESETS[0].name);
  const [customCategory, setCustomCategory] = useState<FakeCallCategory>('Family');
  const [loadingPresets, setLoadingPresets] = useState(true);
  const [presetsNotice, setPresetsNotice] = useState<string | null>(null);
  const [submittingDelay, setSubmittingDelay] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let active = true;
    fakeCallService.fetchFakeCallPresets().then(res => {
      if (!active) return;
      setLoadingPresets(false);
      if (res.ok && res.data.length > 0) {
        setPresets(res.data);
        setPresetsNotice(null);
      } else {
        setPresetsNotice('Using offline caller profiles (server unreachable).');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredPresets = useMemo(() => {
    if (selectedCategory === 'All') return presets;
    return presets.filter(p => p.category === selectedCategory);
  }, [presets, selectedCategory]);

  const selectedPreset = useMemo(
    () => presets.find(p => p.id === selectedPresetId) ?? null,
    [presets, selectedPresetId]
  );

  const handleSelectPreset = (preset: FakeCallCaller) => {
    setSelectedPresetId(preset.id);
    setCustomName(preset.name);
    setCustomCategory(preset.category);
  };

  const handleCustomNameChange = (text: string) => {
    setCustomName(text);
    if (selectedPreset && text.trim() !== selectedPreset.name) {
      setSelectedPresetId(null);
    }
  };

  const handleTriggerOrSchedule = async (delaySeconds: number) => {
    const trimmedName = customName.trim();
    if (!trimmedName) {
      Alert.alert('Caller Name Required', 'Please enter a caller name or choose a caller profile.');
      return;
    }
    if (trimmedName.length > 60) {
      Alert.alert('Caller Name Too Long', 'Caller name must be 60 characters or fewer.');
      return;
    }

    setSubmittingDelay(delaySeconds);
    try {
      const usingPreset = Boolean(selectedPreset && selectedPreset.name === trimmedName);
      const localCaller = usingPreset && selectedPreset ? selectedPreset : buildCustomCaller(trimmedName, customCategory);

      const backendRes = await fakeCallService.requestBackendFakeCall({
        ...(usingPreset && selectedPreset ? { callerPresetId: selectedPreset.id } : { customCallerName: trimmedName }),
        category: localCaller.category,
        delaySeconds,
      });

      const resolvedCaller = backendRes.ok ? backendRes.data.caller : localCaller;
      const backendSessionId = backendRes.ok ? backendRes.data.sessionId : undefined;

      if (delaySeconds === 0) {
        triggerFakeCallNow(resolvedCaller);
        return;
      }

      const scheduleOutcome = await scheduleFakeCall({
        caller: resolvedCaller,
        delaySeconds,
        sessionId: backendSessionId,
      });

      const backendNote = backendRes.ok ? '' : '\n\nNote: Server unreachable, scheduled locally on this device.';
      const bgNote = scheduleOutcome.backgroundSupported
        ? 'An alert notification will also fire if you minimize GuardianX.'
        : 'Keep GuardianX open in the foreground for exact timing (OS suspends JS timers in background).';

      Alert.alert(
        'Fake Call Scheduled',
        `Simulated call from ${resolvedCaller.name} set for ${delaySeconds >= 60 ? `${delaySeconds / 60} minute(s)` : `${delaySeconds} seconds`}.\n\n${bgNote}${backendNote}`
      );
      router.push('/(tabs)');
    } finally {
      setSubmittingDelay(null);
    }
  };

  const handleCancelSchedule = async () => {
    setCancelling(true);
    await cancelScheduledFakeCall();
    setCancelling(false);
    Alert.alert('Schedule Cancelled', 'Your scheduled fake call has been cancelled.');
  };

  return (
    <Screen edges={['bottom']} keyboard>
      <ScreenTitle
        title="Fake Call Setup"
        subtitle="Trigger an in-app simulated incoming call to safely exit uncomfortable situations. No real phone call is placed."
      />

      {scheduledFakeCall ? (
        <Card style={styles.activeScheduleCard}>
          <View style={styles.activeScheduleHeader}>
            <Badge label="Scheduled Call Pending" color={colors.safe} background={colors.safeLight} />
            <Text style={styles.countdownBadge}>{formatScheduleCountdown(fakeCallRemainingMs)}</Text>
          </View>
          <View style={styles.activeCallerRow}>
            <View style={[styles.avatarCircle, { backgroundColor: scheduledFakeCall.caller.avatarColor || colors.primary }]}>
              <Text style={styles.avatarInitials}>
                {scheduledFakeCall.caller.initials || getCallerInitials(scheduledFakeCall.caller.name)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.activeCallerName}>{scheduledFakeCall.caller.name}</Text>
              <Text style={styles.activeCallerSub}>{scheduledFakeCall.caller.lineLabel}</Text>
            </View>
          </View>
          <AppButton
            title="Cancel Scheduled Call"
            icon="times-circle"
            variant="outlineDanger"
            size="medium"
            loading={cancelling}
            onPress={() => void handleCancelSchedule()}
          />
        </Card>
      ) : null}

      <SectionLabel>Caller Profiles</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryScroll} contentContainerStyle={styles.categoryRow}>
        {FAKE_CALL_CATEGORIES.map(category => {
          const active = selectedCategory === category;
          return (
            <Pressable
              key={category}
              onPress={() => setSelectedCategory(category)}
              style={[styles.categoryChip, active && styles.categoryChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>{category}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {presetsNotice ? <Text style={styles.noticeText}>{presetsNotice}</Text> : null}
      {loadingPresets ? <Text style={styles.noticeText}>Syncing caller profiles…</Text> : null}

      <View style={styles.presetsList}>
        {filteredPresets.map(preset => {
          const isSelected = selectedPresetId === preset.id && customName.trim() === preset.name;
          return (
            <Pressable
              key={preset.id}
              onPress={() => handleSelectPreset(preset)}
              style={({ pressed }) => [
                styles.presetCard,
                isSelected && styles.presetCardSelected,
                pressed && { opacity: 0.85 },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
            >
              <View style={[styles.avatarCircle, { backgroundColor: preset.avatarColor || colors.primary }]}>
                <Text style={styles.avatarInitials}>{preset.initials || getCallerInitials(preset.name)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.presetTitleRow}>
                  <Text style={styles.presetName}>{preset.name}</Text>
                  <View style={styles.catTag}>
                    <Text style={styles.catTagText}>{preset.category}</Text>
                  </View>
                </View>
                <Text style={styles.presetSub} numberOfLines={2}>
                  {preset.audioScript}
                </Text>
              </View>
              <FontAwesome5
                name={isSelected ? 'check-circle' : 'circle'}
                size={18}
                color={isSelected ? colors.primary : colors.textSecondary}
              />
            </Pressable>
          );
        })}
      </View>

      <SectionLabel style={{ marginTop: spacing.md }}>Custom Caller Details</SectionLabel>
      <TextField
        icon="user"
        label="Caller Name"
        placeholder="e.g. Mom, Roommate, Campus Security"
        value={customName}
        onChangeText={handleCustomNameChange}
        maxLength={60}
      />

      <Text style={styles.fieldSubLabel}>Caller Category</Text>
      <View style={styles.customCatRow}>
        {CUSTOM_CATEGORIES.map(cat => {
          const active = customCategory === cat;
          return (
            <Pressable
              key={cat}
              onPress={() => {
                setCustomCategory(cat);
                if (selectedPreset && selectedPreset.category !== cat) {
                  setSelectedPresetId(null);
                }
              }}
              style={[styles.categoryChip, active && styles.categoryChipActive]}
              accessibilityRole="button"
            >
              <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>{cat}</Text>
            </Pressable>
          );
        })}
      </View>

      <SectionLabel style={{ marginTop: spacing.lg }}>Trigger or Schedule Call</SectionLabel>
      {FAKE_CALL_DELAYS.map(option => (
        <Pressable
          key={option.seconds}
          disabled={submittingDelay !== null}
          style={({ pressed }) => [
            styles.timingButton,
            option.seconds === 0 && styles.timingButtonImmediate,
            (pressed || submittingDelay === option.seconds) && { opacity: 0.85 },
          ]}
          onPress={() => void handleTriggerOrSchedule(option.seconds)}
          accessibilityRole="button"
          accessibilityLabel={option.label}
        >
          <FontAwesome5
            name={option.icon}
            size={20}
            color={option.seconds === 0 ? colors.white : colors.primary}
            style={styles.timingIcon}
          />
          <Text style={[styles.timingText, option.seconds === 0 && { color: colors.white }]}>
            {submittingDelay === option.seconds ? 'Preparing…' : option.label}
          </Text>
          <FontAwesome5
            name="chevron-right"
            size={15}
            color={option.seconds === 0 ? colors.white : colors.textSecondary}
          />
        </Pressable>
      ))}

      <Card style={styles.infoNoteCard}>
        <View style={styles.infoNoteHeader}>
          <FontAwesome5 name="info-circle" size={16} color={colors.primary} style={{ marginRight: spacing.xs }} />
          <Text style={styles.infoNoteTitle}>How Fake Call Works</Text>
        </View>
        <Text style={styles.infoNoteBody}>
          • Simulated inside GuardianX only — no carrier phone call is made.{'\n'}
          • Delayed calls run reliably while GuardianX is in the foreground. If you switch apps, Android/iOS suspends JavaScript timers, so GuardianX schedules a local notification fallback to wake the call screen when tapped.
        </Text>
      </Card>
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    activeScheduleCard: {
      marginBottom: spacing.xl,
      borderWidth: 1.5,
      borderColor: c.safe,
    },
    activeScheduleHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    countdownBadge: {
      fontSize: fontSize.h2,
      fontWeight: fontWeight.black,
      color: c.primary,
      fontVariant: ['tabular-nums'],
    },
    activeCallerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.lg,
    },
    activeCallerName: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    activeCallerSub: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      marginTop: 2,
    },
    categoryScroll: {
      marginBottom: spacing.md,
    },
    categoryRow: {
      gap: spacing.xs,
      paddingRight: spacing.md,
    },
    customCatRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.md,
    },
    categoryChip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      minHeight: layout.minTouch - 6,
      justifyContent: 'center',
      borderRadius: radius.round,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
    },
    categoryChipActive: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    categoryChipText: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
    categoryChipTextActive: {
      color: c.white,
    },
    noticeText: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginBottom: spacing.sm,
    },
    presetsList: {
      gap: spacing.sm,
      marginBottom: spacing.lg,
    },
    presetCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      padding: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      ...s.subtle,
    },
    presetCardSelected: {
      borderColor: c.primary,
      borderWidth: 1.5,
      backgroundColor: c.primaryLight,
    },
    avatarCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: spacing.md,
    },
    avatarInitials: {
      color: '#FFFFFF',
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
    },
    presetTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: 4,
    },
    presetName: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    catTag: {
      backgroundColor: c.primaryLight,
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
      borderRadius: radius.sm,
    },
    catTagText: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.semibold,
      color: c.primary,
    },
    presetSub: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      lineHeight: 18,
      marginRight: spacing.xs,
    },
    fieldSubLabel: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.textSecondary,
      marginBottom: spacing.xs,
    },
    timingButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      padding: spacing.lg,
      borderRadius: radius.lg,
      marginBottom: spacing.sm,
      borderWidth: 1,
      borderColor: c.border,
      ...s.subtle,
    },
    timingButtonImmediate: {
      backgroundColor: c.primary,
      borderColor: c.primary,
      ...s.primaryGlow,
    },
    timingIcon: {
      width: 30,
    },
    timingText: {
      flex: 1,
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    infoNoteCard: {
      marginTop: spacing.md,
      backgroundColor: c.card,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: c.border,
    },
    infoNoteHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.xs,
    },
    infoNoteTitle: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    infoNoteBody: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      lineHeight: 19,
    },
  });
