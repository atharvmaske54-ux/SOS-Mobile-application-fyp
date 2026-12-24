import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { Screen, AppButton, TextField, FormModal, ActionRow } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useAppContext } from '../../context/AppContext';
import { getListeningStatusMeta } from '../../logic/voiceSos';
import { useFloatingSos } from '../../hooks/useFloatingSos';
import { useForm } from '../../hooks/useForm';
import { useTheme, useThemedStyles } from '../../hooks/useTheme';
import * as floatingSos from '../../services/floatingSosService';
import { CALL_TARGETS, getCallSettings } from '../../services/sosCallService';
import { getCurrentLocation } from '../../services/locationService';
import { fetchServerHealth, ServerHealth } from '../../services/api';
import { getPermission, isSmsAvailable, PermissionKind, requestOrOpenSettings } from '../../services/permissionsService';
import { formatPhone, validateName, validatePhone, validateRequired } from '../../utils/validation';
import { fontSize, fontWeight, layout, radius, spacing, Palette } from '../../constants/theme';
import { LatLng } from '../../types';

export default function SettingsScreen() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const { user, updateProfile, logout } = useAuth();
  const { voiceSosEnabled, voiceListeningState, voiceSosPhrase } = useAppContext();
  const voiceStatus = getListeningStatusMeta(voiceListeningState);

  // ---- Real device permission status (refreshed when returning from phone Settings) ----
  const [perms, setPerms] = useState({ location: false, microphone: false, sms: false });
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);
  const [healthError, setHealthError] = useState(false);

  const loadPermissions = useCallback(() => {
    readPermissions().then(setPerms);
    void fetchServerHealth().then(res => {
      if (res.ok) {
        setServerHealth(res.data);
        setHealthError(false);
      } else {
        setServerHealth(null);
        setHealthError(true);
      }
    });
  }, []);
  useEffect(() => {
    loadPermissions();
    const sub = AppState.addEventListener('change', s => s === 'active' && loadPermissions());
    return () => sub.remove();
  }, [loadPermissions]);

  const togglePermission = (kind: PermissionKind) => {
    requestOrOpenSettings(kind).then(loadPermissions);
  };

  // ---- Edit profile (name + phone) ----
  const [profileOpen, setProfileOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const profileForm = useForm({ name: '', phone: '' }, { name: validateName, phone: validatePhone });

  const openProfile = () => {
    profileForm.reset();
    profileForm.setValues({ name: user?.name ?? '', phone: user?.phone ?? '' });
    setProfileOpen(true);
  };
  const saveProfile = async () => {
    if (!profileForm.validate()) return;
    setSavingProfile(true);
    const result = await updateProfile(profileForm.values);
    setSavingProfile(false);
    if (result.ok) setProfileOpen(false);
    else Alert.alert('Could not save', result.error);
  };

  // ---- Edit saved location (allowed once, as in the original app) ----
  const [locationOpen, setLocationOpen] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<LatLng | null>(null);
  const locationForm = useForm({ address: '' }, { address: v => validateRequired(v, 'an address') });

  const openLocation = () => {
    locationForm.reset();
    locationForm.setValues({ address: user?.location?.address || user?.homeAddress || '' });
    setGpsCoords(null);
    setLocationOpen(true);
  };
  const useGps = async () => {
    setGpsLoading(true);
    const here = await getCurrentLocation();
    setGpsLoading(false);
    if (!here.ok) return Alert.alert('Location unavailable', here.error);
    setGpsCoords(here.coords);
    locationForm.setField('address')(here.address);
  };
  const saveLocation = () => {
    if (!locationForm.validate()) return;
    // One-time change, so confirm first.
    Alert.alert('Save location?', 'You can change your saved location only once.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Save',
        onPress: async () => {
          setSavingLocation(true);
          const address = locationForm.values.address.trim();
          const result = await updateProfile(gpsCoords ? { address, location: { ...gpsCoords, address } } : { address });
          setSavingLocation(false);
          if (result.ok) setLocationOpen(false);
          else Alert.alert('Could not save', result.error);
        },
      },
    ]);
  };

  const confirmLogout = () =>
    Alert.alert('Log Out', 'Are you sure you want to log out of GuardianX?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log Out', style: 'destructive', onPress: () => void logout() },
    ]);

  const address = user?.location?.address || user?.homeAddress;
  const coords = user?.location?.latitude ? `${user.location.latitude.toFixed(4)}, ${user.location.longitude.toFixed(4)}` : null;
  const locationLocked = Boolean(user?.location?.isEditedOnce);

  return (
    <Screen edges={[]} padded={false}>
      {/* Profile */}
      <View style={styles.profileSection}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{user?.name?.charAt(0).toUpperCase() || 'U'}</Text>
        </View>
        <View style={styles.nameRow}>
          <Text style={styles.profileName} numberOfLines={1}>
            {user?.name}
          </Text>
          <Pressable onPress={openProfile} style={styles.editBtn} accessibilityRole="button" accessibilityLabel="Edit name and phone">
            <FontAwesome5 name="pen" size={13} color={colors.primary} />
          </Pressable>
        </View>
        <Text style={styles.profileEmail}>{user?.email}</Text>
        <Pressable onPress={user?.phone ? undefined : openProfile} disabled={!!user?.phone}>
          <Text style={[styles.profilePhone, !user?.phone && { color: colors.primary, fontWeight: fontWeight.semibold }]}>
            {user?.phone ? `📞 ${formatPhone(user.phone)}` : '+ Add your phone number'}
          </Text>
        </Pressable>
      </View>

      {/* Saved location */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <FontAwesome5 name="map-marker-alt" size={16} color={colors.primary} style={{ marginRight: spacing.xs }} />
            <Text style={styles.sectionTitle}>User Location</Text>
          </View>
          {locationLocked ? (
            <View style={styles.lockedBadge}>
              <FontAwesome5 name="lock" size={11} color={colors.textSecondary} style={{ marginRight: spacing.xxs }} />
              <Text style={styles.lockedBadgeText}>Locked (Edited Once)</Text>
            </View>
          ) : (
            <Pressable onPress={openLocation} style={styles.editLocationBtn} accessibilityRole="button">
              <FontAwesome5 name="edit" size={12} color={colors.primary} style={{ marginRight: spacing.xxs }} />
              <Text style={styles.editLocationBtnText}>Edit Location (1 Time)</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.locationCard}>
          <InfoRow icon="home" label="Saved Address / Location" value={address || 'Not set yet'} />
          {coords ? <InfoRow icon="crosshairs" label="GPS Coordinates" value={coords} mono /> : null}
          <View style={styles.syncBadge}>
            <FontAwesome5
              name={serverHealth?.storageMode === 'mongodb' ? 'database' : 'hdd'}
              size={10}
              color={serverHealth?.storageMode === 'mongodb' ? colors.safe : colors.medium}
              style={{ marginRight: 6 }}
            />
            <Text style={[styles.syncText, serverHealth?.storageMode !== 'mongodb' && { color: colors.medium }]}>
              {healthError
                ? 'Server unreachable — using cached profile on phone'
                : serverHealth
                  ? `Storage: ${serverHealth.storageLabel}`
                  : 'Checking server storage status…'}
            </Text>
          </View>
        </View>
      </View>

      {/* Permissions: switches show the phone's real setting and open it when tapped */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { marginBottom: spacing.sm }]}>Device Permissions</Text>
        <PermissionRow
          icon="location-arrow"
          title="Location Access"
          subtitle="Real-time GPS tracking & safe routing"
          value={perms.location}
          onToggle={() => togglePermission('location')}
        />
        <PermissionRow
          icon="microphone"
          title="Microphone Access"
          subtitle="Emergency voice SOS detection"
          value={perms.microphone}
          onToggle={() => togglePermission('microphone')}
        />
        <PermissionRow
          icon="sms"
          title="SMS Alerts"
          subtitle={perms.sms ? 'Ready to message your emergency contacts' : 'This device cannot send SMS'}
          value={perms.sms}
        />
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { marginBottom: spacing.sm }]}>Voice-Activated SOS</Text>
        <ActionRow
          icon="microphone"
          tone={voiceSosEnabled ? 'safe' : 'default'}
          title={voiceSosEnabled ? voiceStatus.label : 'Configure Voice-Activated SOS'}
          subtitle={`Phrase: "${voiceSosPhrase}" · Tap to configure or test`}
          onPress={() => router.push('/voice-sos')}
          style={{ marginBottom: 0 }}
        />
      </View>

      <FloatingSosSection />

      <View style={{ paddingHorizontal: layout.screenPadding, marginTop: spacing.sm, marginBottom: spacing.xxxl }}>
        <AppButton title="Log Out" icon="sign-out-alt" variant="outlineDanger" size="medium" onPress={confirmLogout} />
      </View>

      <FormModal visible={profileOpen} title="Edit Profile" onClose={() => setProfileOpen(false)} onSave={saveProfile} saving={savingProfile}>
        <TextField icon="user" placeholder="Full Name" value={profileForm.values.name} onChangeText={profileForm.setField('name')} error={profileForm.errors.name} />
        <TextField
          icon="phone"
          placeholder="Phone Number"
          keyboardType="phone-pad"
          value={profileForm.values.phone}
          onChangeText={profileForm.setField('phone')}
          error={profileForm.errors.phone}
        />
      </FormModal>

      <FormModal
        visible={locationOpen}
        title="Edit Location"
        subtitle="Type your address or use your current GPS position. This can be changed only once."
        onClose={() => setLocationOpen(false)}
        onSave={saveLocation}
        saving={savingLocation}
      >
        <TextField icon="map-marker-alt" placeholder="Home Address" value={locationForm.values.address} onChangeText={locationForm.setField('address')} error={locationForm.errors.address} />
        <AppButton title="Use Current GPS Location" icon="crosshairs" variant="soft" size="medium" onPress={useGps} loading={gpsLoading} style={{ marginBottom: spacing.md }} />
      </FormModal>
    </Screen>
  );

}

async function readPermissions() {
  const [location, microphone, sms] = await Promise.all([getPermission('location'), getPermission('microphone'), isSmsAvailable()]);
  return { location: location.granted, microphone: microphone.granted, sms };
}

// Floating SOS bubble: both switches first need the permissions explained on the /floating-sos screen.
function FloatingSosSection() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const { state, ready, refresh } = useFloatingSos();
  // Read again when the user comes back from the "Call after SOS" screen.
  const [callSettings, setCallSettings] = useState(getCallSettings);
  useFocusEffect(useCallback(() => setCallSettings(getCallSettings()), []));

  const change = (on: boolean, apply: () => string | null | void) => {
    if (on && !ready) {
      router.push('/floating-sos');
      return;
    }
    const problem = apply();
    if (problem) Alert.alert('Could not start the bubble', problem);
    void refresh();
  };

  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { marginBottom: spacing.sm }]}>Floating SOS</Text>
      {floatingSos.isSupported ? (
        <>
          <PermissionRow
            icon="shield-alt"
            title="Floating SOS bubble"
            subtitle="SOS button on top of other apps"
            value={state?.enabled ?? false}
            onToggle={() => {
              const on = !state?.enabled;
              change(on, () => (on ? floatingSos.turnOn(colors.danger) : floatingSos.turnOff()));
            }}
          />
          <PermissionRow
            icon="route"
            title="Start automatically when navigation begins"
            subtitle="Shows the bubble during the trip"
            value={state?.autoStartNavigation ?? false}
            onToggle={() => {
              const on = !state?.autoStartNavigation;
              change(on, () => floatingSos.setAutoStartNavigation(on));
            }}
          />
          <ActionRow
            icon="shield-alt"
            title="Set up Floating SOS"
            subtitle="Permissions, battery and help"
            onPress={() => router.push('/floating-sos')}
            style={{ marginBottom: 0 }}
          />
        </>
      ) : (
        <Text style={styles.settingSub}>Available in the Android app build</Text>
      )}
      {callSettings ? (
        <ActionRow
          icon="phone-alt"
          title="After SOS, call"
          subtitle={`${callSettings.testMode ? 'TEST MODE · ' : ''}${CALL_TARGETS.find(t => t.value === callSettings.target)?.label}`}
          onPress={() => router.push('/sos-call')}
          style={{ marginTop: spacing.md, marginBottom: 0 }}
        />
      ) : null}
    </View>
  );
}

function InfoRow({ icon, label, value, mono }: { icon: 'home' | 'crosshairs'; label: string; value: string; mono?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View style={styles.locationRow}>
      <View style={styles.locIconCircle}>
        <FontAwesome5 name={icon} size={14} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.locLabel}>{label}</Text>
        <Text style={[styles.locValue, mono && { fontFamily: 'monospace', fontSize: 13 }]} numberOfLines={2}>
          {value}
        </Text>
      </View>
    </View>
  );
}

// The switch mirrors the phone's real permission; changing it asks for (or opens) the setting.
function PermissionRow(props: { icon: 'location-arrow' | 'microphone' | 'sms' | 'shield-alt' | 'route'; title: string; subtitle: string; value: boolean; onToggle?: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View style={styles.settingRow}>
      <View style={styles.settingInfo}>
        <FontAwesome5 name={props.icon} size={18} color={colors.primary} style={styles.settingIcon} />
        <View style={{ flex: 1 }}>
          <Text style={styles.settingText}>{props.title}</Text>
          <Text style={styles.settingSub}>{props.subtitle}</Text>
        </View>
      </View>
      <Switch
        value={props.value}
        onValueChange={props.onToggle}
        disabled={!props.onToggle}
        trackColor={{ false: colors.border, true: colors.safe }}
        accessibilityLabel={props.title}
      />
    </View>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    profileSection: {
      alignItems: 'center',
      paddingVertical: 28,
      paddingHorizontal: spacing.lg,
      backgroundColor: c.card,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.primaryLight, justifyContent: 'center', alignItems: 'center', marginBottom: spacing.sm },
    avatarText: { fontSize: fontSize.h1, fontWeight: fontWeight.bold, color: c.primary },
    nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', maxWidth: '100%' },
    profileName: { fontSize: fontSize.heading, fontWeight: fontWeight.bold, color: c.text, flexShrink: 1 },
    editBtn: { width: layout.minTouch, height: layout.minTouch, justifyContent: 'center', alignItems: 'center' },
    profileEmail: { fontSize: fontSize.small, color: c.textSecondary },
    profilePhone: { fontSize: 13, color: c.textSecondary, marginTop: spacing.xxs, paddingVertical: spacing.xxs },
    section: { marginTop: 18, paddingHorizontal: layout.screenPadding },
    sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: spacing.xs },
    sectionTitle: { fontSize: fontSize.body, fontWeight: fontWeight.bold, color: c.text },
    editLocationBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.primaryLight,
      paddingHorizontal: 10,
      minHeight: layout.minTouch - 12,
      borderRadius: radius.md,
    },
    editLocationBtnText: { fontSize: fontSize.caption, fontWeight: fontWeight.semibold, color: c.primary },
    lockedBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.border, paddingHorizontal: 10, paddingVertical: spacing.xxs, borderRadius: radius.md },
    lockedBadgeText: { fontSize: 11, fontWeight: fontWeight.semibold, color: c.textSecondary },
    locationCard: { backgroundColor: c.card, borderRadius: 14, padding: spacing.md, borderWidth: 1, borderColor: c.border, gap: 10 },
    locationRow: { flexDirection: 'row', alignItems: 'flex-start' },
    locIconCircle: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.primaryLight, justifyContent: 'center', alignItems: 'center', marginRight: spacing.sm, marginTop: 2 },
    locLabel: { fontSize: fontSize.caption, color: c.textSecondary, fontWeight: fontWeight.semibold },
    locValue: { fontSize: fontSize.small, color: c.text, marginTop: 2, fontWeight: fontWeight.medium },
    syncBadge: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xxs, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
    syncText: { fontSize: 11, color: c.safe, fontWeight: fontWeight.semibold },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
      paddingHorizontal: spacing.md,
      backgroundColor: c.card,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: 10,
    },
    settingInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: spacing.sm },
    settingIcon: { marginRight: 14, width: 24, textAlign: 'center' },
    settingText: { fontSize: 15, fontWeight: fontWeight.semibold, color: c.text },
    settingSub: { fontSize: fontSize.caption, color: c.textSecondary, marginTop: 2 },
  });
