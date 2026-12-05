import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { AppButton, Badge, Card, Screen, ScreenTitle, SectionLabel, StateView, TextField } from '../components/ui';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { createIncidentReport, fetchMyIncidentReports, IncidentReport } from '../services/incidentService';
import { getCurrentLocation } from '../services/locationService';
import { LatLng } from '../types';
import { fontSize, fontWeight, layout, Palette, radius, Shadows, spacing } from '../constants/theme';

const INCIDENT_TYPES = [
  'Poor Lighting',
  'Harassment',
  'Stalking',
  'Unsafe Area',
  'Suspicious Activity',
  'General Safety Hazard',
];

export default function ReportIncidentScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();

  const [type, setType] = useState(INCIDENT_TYPES[0]);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [coords, setCoords] = useState<LatLng | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [reports, setReports] = useState<IncidentReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [reportsError, setReportsError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    setReportsError(null);
    const res = await fetchMyIncidentReports();
    if (res.ok) setReports(res.data);
    else setReportsError(res.error);
    setLoadingReports(false);
  }, []);

  useEffect(() => {
    let active = true;
    fetchMyIncidentReports().then(res => {
      if (!active) return;
      if (res.ok) setReports(res.data);
      else setReportsError(res.error);
      setLoadingReports(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const detectLocation = async () => {
    setLocating(true);
    const res = await getCurrentLocation();
    setLocating(false);
    if (!res.ok) {
      Alert.alert('Location Unavailable', res.error);
      return;
    }
    setCoords(res.coords);
    setLocation(res.address);
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!description.trim()) {
      setFormError('Please describe the safety issue or incident.');
      return;
    }
    if (!location.trim()) {
      setFormError('Please enter a location or tap Use Current GPS Location.');
      return;
    }

    setSubmitting(true);
    const res = await createIncidentReport({
      type,
      description,
      location,
      coords,
      isAnonymous,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error);
      return;
    }

    setDescription('');
    Alert.alert('Report Submitted', `Incident ${res.data.id} has been recorded.`);
    void loadReports();
  };

  return (
    <Screen edges={['bottom']} keyboard>
      <ScreenTitle
        title="Report Safety Incident"
        subtitle="Report unsafe lighting, harassment, or hazards. Enable Anonymous mode to hide your name on public/submitted logs."
      />

      <SectionLabel>Incident Category</SectionLabel>
      <View style={styles.chipRow}>
        {INCIDENT_TYPES.map(item => {
          const active = type === item;
          return (
            <Pressable
              key={item}
              onPress={() => setType(item)}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{item}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextField
        icon="map-marker-alt"
        label="Location"
        placeholder="e.g. Station West Exit, Gate 2"
        value={location}
        onChangeText={setLocation}
      />

      <AppButton
        title={locating ? 'Detecting GPS...' : 'Use Current GPS Location'}
        icon="crosshairs"
        variant="soft"
        size="medium"
        loading={locating}
        onPress={() => void detectLocation()}
        style={{ marginBottom: spacing.md }}
      />

      <Text style={styles.inputLabel}>Description</Text>
      <View style={styles.textAreaWrap}>
        <TextInput
          style={styles.textArea}
          placeholder="Describe what happened or why this area feels unsafe..."
          placeholderTextColor={colors.textSecondary}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
          value={description}
          onChangeText={setDescription}
          maxLength={600}
        />
      </View>

      <Card style={styles.anonCard}>
        <View style={styles.anonRow}>
          <View style={{ flex: 1, marginRight: spacing.md }}>
            <Text style={styles.anonTitle}>Submit Anonymously</Text>
            <Text style={styles.anonSub}>Displays &ldquo;Anonymous Citizen&rdquo; as the reporter name</Text>
          </View>
          <Switch
            value={isAnonymous}
            onValueChange={setIsAnonymous}
            trackColor={{ false: colors.border, true: colors.safe }}
            accessibilityLabel="Submit report anonymously"
          />
        </View>
      </Card>

      {formError ? <StateView state="error" message={formError} /> : null}

      <AppButton
        title="Submit Report"
        icon="flag"
        loading={submitting}
        onPress={() => void handleSubmit()}
        style={{ marginBottom: spacing.xxl }}
      />

      <SectionLabel>My Submitted Reports</SectionLabel>
      {loadingReports ? <StateView state="loading" message="Loading your reports…" /> : null}
      {!loadingReports && reportsError ? (
        <StateView state="error" message={reportsError} actionLabel="Retry" onAction={() => void loadReports()} />
      ) : null}
      {!loadingReports && !reportsError && reports.length === 0 ? (
        <StateView state="empty" icon="clipboard-list" message="You have not submitted any safety incident reports yet." />
      ) : null}

      {reports.map(item => (
        <Card key={item.id} style={styles.reportCard}>
          <View style={styles.reportHeader}>
            <Text style={styles.reportType}>{item.type}</Text>
            <Badge label={item.status} color={colors.primary} background={colors.primaryLight} />
          </View>
          <Text style={styles.reportLocation}>{item.location}</Text>
          <Text style={styles.reportDesc}>{item.description}</Text>
          <Text style={styles.reportMeta}>
            {item.id} · {item.isAnonymous ? 'Anonymous' : item.reporterName} · {item.dateTime}
          </Text>
        </Card>
      ))}
    </Screen>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.lg,
    },
    chip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      minHeight: layout.minTouch - 6,
      justifyContent: 'center',
      borderRadius: radius.round,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
    },
    chipActive: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    chipText: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
    chipTextActive: {
      color: c.white,
    },
    inputLabel: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
      marginBottom: spacing.sm,
    },
    textAreaWrap: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.inputBorder,
      padding: spacing.md,
      marginBottom: spacing.md,
      ...s.subtle,
    },
    textArea: {
      minHeight: 96,
      fontSize: fontSize.body,
      color: c.text,
    },
    anonCard: {
      marginBottom: spacing.lg,
    },
    anonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    anonTitle: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    anonSub: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
      marginTop: 2,
    },
    reportCard: {
      marginBottom: spacing.sm,
      borderWidth: 1,
      borderColor: c.border,
    },
    reportHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.xs,
      marginBottom: spacing.xxs,
    },
    reportType: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
      flex: 1,
    },
    reportLocation: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.semibold,
      color: c.primary,
      marginBottom: spacing.xxs,
    },
    reportDesc: {
      fontSize: fontSize.small,
      color: c.text,
      lineHeight: 20,
      marginBottom: spacing.xs,
    },
    reportMeta: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
    },
  });
