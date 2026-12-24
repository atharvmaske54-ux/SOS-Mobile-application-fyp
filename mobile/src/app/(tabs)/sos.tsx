import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppButton, Badge, Card } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { useTheme, useThemedStyles } from '../../hooks/useTheme';
import { getCallSettings, openDialer } from '../../services/sosCallService';
import { fontSize, fontWeight, layout, Palette, radius, Shadows, spacing } from '../../constants/theme';

const QUICK_DIAL_NUMBERS = [
  { number: '112', label: 'Emergency', icon: 'shield-alt' as const },
  { number: '103', label: 'Women (Mumbai)', icon: 'female' as const },
  { number: '1091', label: 'Women Helpline', icon: 'female' as const },
  { number: '100', label: 'Police', icon: 'user-shield' as const },
  { number: '108', label: 'Ambulance', icon: 'ambulance' as const },
  { number: 'police', label: 'Nearest station', icon: 'map-marker-alt' as const },
];

export default function SOSScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const {
    contacts,
    triggerSOS,
    manualSosLoading,
    activeSosSession,
    voiceSosLoading,
    resolveActiveSosSession,
  } = useAppContext();

  const [sosProgress] = useState(() => new Animated.Value(0));
  const [sosScale] = useState(() => new Animated.Value(1));
  const [isHolding, setIsHolding] = useState(false);
  const [testMode, setTestMode] = useState(false);
  useFocusEffect(useCallback(() => setTestMode(getCallSettings()?.testMode ?? false), []));
  const sosTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (sosTimeout.current) {
        clearTimeout(sosTimeout.current);
        sosTimeout.current = null;
      }
    };
  }, []);

  const handleSosPressIn = () => {
    if (manualSosLoading) return;
    setIsHolding(true);
    Animated.parallel([
      Animated.timing(sosProgress, {
        toValue: 1,
        duration: 3000,
        useNativeDriver: false,
      }),
      Animated.spring(sosScale, {
        toValue: 0.9,
        useNativeDriver: true,
      }),
    ]).start();

    if (sosTimeout.current) clearTimeout(sosTimeout.current);
    sosTimeout.current = setTimeout(() => {
      void triggerSOS();
      handleSosPressOut();
    }, 3000);
  };

  const handleSosPressOut = () => {
    setIsHolding(false);
    if (sosTimeout.current) {
      clearTimeout(sosTimeout.current);
      sosTimeout.current = null;
    }

    Animated.parallel([
      Animated.timing(sosProgress, {
        toValue: 0,
        duration: 300,
        useNativeDriver: false,
      }),
      Animated.spring(sosScale, {
        toValue: 1,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const fillWidth = sosProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const handleCall = (phone: string) => {
    void openDialer(phone).then(problem => problem && Alert.alert('Call not made', problem));
  };

  const handleResolveSos = async () => {
    const res = await resolveActiveSosSession('User marked safe from SOS screen');
    if (!res.ok) {
      Alert.alert('Could Not Resolve SOS', res.error);
    } else {
      Alert.alert('SOS Resolved', 'Your emergency SOS session has been marked as resolved.');
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Emergency SOS</Text>
          <Text style={styles.subtitle}>Alert your trusted contacts with your live GPS location and record an emergency session.</Text>
        </View>

        {activeSosSession ? (
          <Card style={styles.activeSosCard}>
            <View style={styles.activeSosHeader}>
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

        <View style={styles.sosContainer}>
          <Text style={styles.sosInstruction}>
            {manualSosLoading ? 'DISPATCHING SOS...' : isHolding ? 'KEEP HOLDING...' : 'HOLD FOR 3 SEC TO SOS'}
          </Text>

          <Pressable
            onPressIn={handleSosPressIn}
            onPressOut={handleSosPressOut}
            disabled={manualSosLoading}
            style={styles.sosPressableArea}
            accessibilityRole="button"
            accessibilityLabel="Hold for 3 seconds to trigger emergency SOS"
          >
            <Animated.View style={[styles.sosOuterCircle, { transform: [{ scale: sosScale }] }]}>
              <View style={styles.sosInnerCircle}>
                <Animated.View style={[styles.sosFill, { height: fillWidth, bottom: 0 }]} />
                <FontAwesome5 name="shield-alt" size={48} color={colors.white} style={{ zIndex: 10 }} />
                <Text style={styles.sosText}>{manualSosLoading ? '...' : 'SOS'}</Text>
              </View>
            </Animated.View>
          </Pressable>
        </View>

        {/* Quick Dial Emergency Helplines */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeader}>Quick Dial Emergency Numbers</Text>
          {testMode ? <Text style={styles.testMode}>TEST MODE: calls go to the test helpline</Text> : null}
          <View style={styles.quickDialGrid}>
            {QUICK_DIAL_NUMBERS.map(item => (
              <TouchableOpacity
                key={item.number}
                style={styles.quickDialTile}
                onPress={() => handleCall(item.number)}
                accessibilityRole="button"
                accessibilityLabel={`Call ${item.label} ${item.number}`}
              >
                <View style={styles.quickDialIcon}>
                  <FontAwesome5 name={item.icon} size={15} color={colors.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.quickDialNum}>{item.number === 'police' ? 'Police' : item.number}</Text>
                  <Text style={styles.quickDialLabel} numberOfLines={1}>
                    {item.label}
                  </Text>
                </View>
                <FontAwesome5 name="phone-alt" size={13} color={colors.safe} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Trusted Contacts */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeader}>Trusted Contacts</Text>
            <TouchableOpacity onPress={() => router.push('/contacts')} accessibilityRole="button">
              <Text style={styles.manageLink}>Manage</Text>
            </TouchableOpacity>
          </View>

          {contacts.length === 0 ? (
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyText}>No trusted contacts added yet. Add a contact so SOS can message them.</Text>
              <AppButton title="Add Trusted Contact" icon="user-plus" size="medium" variant="soft" onPress={() => router.push('/contacts')} />
            </Card>
          ) : (
            contacts.map(contact => (
              <View key={contact.id} style={styles.contactCard}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{contact.name.charAt(0).toUpperCase()}</Text>
                </View>

                <View style={styles.contactInfo}>
                  <Text style={styles.contactName}>{contact.name}</Text>
                  <Text style={styles.contactPhone}>
                    {contact.phone}
                    {contact.isPrimary ? ' · Primary' : ''}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.callButton}
                  onPress={() => handleCall(contact.phone)}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${contact.name}`}
                >
                  <FontAwesome5 name="phone-alt" size={14} color={colors.white} />
                  <Text style={styles.callText}>Call</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>

        <TouchableOpacity
          style={styles.voiceSosCard}
          onPress={() => router.push('/voice-sos')}
          accessibilityRole="button"
          accessibilityLabel="Open Voice-Activated SOS settings"
        >
          <View style={styles.avatar}>
            <FontAwesome5 name="microphone" size={18} color={colors.primary} />
          </View>
          <View style={styles.contactInfo}>
            <Text style={styles.contactName}>Voice-Activated SOS</Text>
            <Text style={styles.contactPhone}>Configure voice phrase, permissions &amp; test mode</Text>
          </View>
          <FontAwesome5 name="chevron-right" size={14} color={colors.textSecondary} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
    },
    scrollContent: {
      padding: layout.screenPadding,
      paddingBottom: spacing.xxxl,
      alignItems: 'center',
    },
    header: {
      alignItems: 'center',
      marginBottom: spacing.xl,
    },
    title: {
      fontSize: fontSize.h1,
      fontWeight: fontWeight.bold,
      color: c.danger,
      marginBottom: spacing.xs,
    },
    subtitle: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
    },
    activeSosCard: {
      width: '100%',
      marginBottom: spacing.xl,
      borderWidth: 1.5,
      borderColor: c.danger,
    },
    activeSosHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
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
    sosContainer: {
      alignItems: 'center',
      marginBottom: spacing.xxl,
    },
    sosInstruction: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      fontWeight: fontWeight.bold,
      letterSpacing: 1.5,
      marginBottom: spacing.lg,
    },
    sosPressableArea: {
      width: 240,
      height: 240,
      justifyContent: 'center',
      alignItems: 'center',
    },
    sosOuterCircle: {
      width: 240,
      height: 240,
      borderRadius: 120,
      backgroundColor: c.dangerLight,
      justifyContent: 'center',
      alignItems: 'center',
    },
    sosInnerCircle: {
      width: 192,
      height: 192,
      borderRadius: 96,
      backgroundColor: c.dangerLight,
      justifyContent: 'center',
      alignItems: 'center',
      overflow: 'hidden',
      ...s.dangerGlow,
    },
    sosFill: {
      position: 'absolute',
      width: '100%',
      backgroundColor: c.danger,
    },
    sosText: {
      color: c.white,
      fontSize: fontSize.h1,
      fontWeight: fontWeight.black,
      marginTop: spacing.xs,
      zIndex: 10,
      letterSpacing: 2,
    },
    sectionBlock: {
      width: '100%',
      marginBottom: spacing.xl,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.sm,
    },
    sectionHeader: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.primary,
      marginBottom: spacing.sm,
    },
    manageLink: {
      fontSize: fontSize.small,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    testMode: { fontSize: fontSize.small, fontWeight: fontWeight.bold, color: c.medium, marginBottom: spacing.sm },
    quickDialGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    quickDialTile: {
      flexGrow: 1,
      minWidth: '46%',
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.lg,
      padding: spacing.sm,
      gap: spacing.xs,
      ...s.subtle,
    },
    quickDialIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: c.dangerLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickDialNum: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.black,
      color: c.text,
    },
    quickDialLabel: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
    },
    emptyCard: {
      alignItems: 'center',
      gap: spacing.md,
    },
    emptyText: {
      textAlign: 'center',
      color: c.textSecondary,
      fontSize: fontSize.small,
      lineHeight: 20,
    },
    contactCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      padding: spacing.md,
      borderRadius: radius.lg,
      marginBottom: spacing.sm,
      borderWidth: 1,
      borderColor: c.border,
      ...s.subtle,
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: c.primaryLight,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: spacing.md,
    },
    avatarText: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    contactInfo: {
      flex: 1,
    },
    contactName: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
      marginBottom: 2,
    },
    contactPhone: {
      fontSize: fontSize.small,
      color: c.textSecondary,
    },
    callButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.safe,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderRadius: radius.round,
      gap: 6,
    },
    callText: {
      color: c.white,
      fontWeight: fontWeight.bold,
      fontSize: fontSize.small,
    },
    voiceSosCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      padding: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      width: '100%',
      ...s.subtle,
    },
  });
