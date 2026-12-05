import { Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as SMS from 'expo-sms';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppContext } from '../../context/AppContext';
import { useTheme, useThemedStyles } from '../../hooks/useTheme';
import { useLiveLocation } from '../../hooks/useLiveLocation';
import { fontSize, fontWeight, layout, Palette, radius, Shadows, spacing } from '../../constants/theme';
import { FormModal, TextField } from '../../components/ui';
import { GroupMap, GroupMapPin } from '../../components/group/GroupMap';
import {
  canShowOnMap,
  formatLastSeen,
  GROUP_REFRESH_MS,
  GroupMember,
  MemberLocation,
  memberStatusLabel,
  validateNewMember,
} from '../../logic/groupSafety';
import { fetchMemberLocation, loadGroupMembers, saveGroupMembers } from '../../services/groupSafetyService';

export default function GroupScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { contacts } = useAppContext();
  const { location } = useLiveLocation();

  // ---- Group members on the map (each member shares their Live Location link with you) ----
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [locations, setLocations] = useState<Record<string, MemberLocation>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLink, setNewLink] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    void loadGroupMembers().then(setMembers);
  }, []);

  const refreshLocations = useCallback(async (list: GroupMember[]) => {
    const results = await Promise.all(list.map(async m => [m.id, await fetchMemberLocation(m.shareToken)] as const));
    setLocations(Object.fromEntries(results));
  }, []);

  // Refresh every 15 s, only while the Group tab is open.
  useFocusEffect(
    useCallback(() => {
      if (members.length === 0) return undefined;
      void refreshLocations(members);
      const timer = setInterval(() => void refreshLocations(members), GROUP_REFRESH_MS);
      return () => clearInterval(timer);
    }, [members, refreshLocations])
  );

  const pins: GroupMapPin[] = useMemo(
    () =>
      members.flatMap(m => {
        const loc = locations[m.id];
        if (!canShowOnMap(loc)) return [];
        return [{
          id: m.id,
          name: m.name,
          coordinate: { latitude: loc.latitude, longitude: loc.longitude },
          live: loc.status === 'live',
          subtitle: loc.status === 'live' ? 'Live now' : `Last seen ${formatLastSeen(loc.updatedAt)}`,
        }];
      }),
    [members, locations]
  );

  const closeAdd = () => {
    setAddOpen(false);
    setNewName('');
    setNewLink('');
    setAddError(null);
  };

  const handleAddMember = async () => {
    const check = validateNewMember(newName, newLink, members);
    if (!check.ok) {
      setAddError(check.error);
      return;
    }
    const member: GroupMember = {
      id: `GM-${Date.now()}`,
      name: check.name,
      shareToken: check.token,
      addedAt: new Date().toISOString(),
    };
    const next = [...members, member];
    setMembers(next);
    setLocations(prev => ({ ...prev, [member.id]: { status: 'loading' } }));
    await saveGroupMembers(next);
    closeAdd();
  };

  const handleRemoveMember = (member: GroupMember) => {
    Alert.alert('Remove Member', `Remove ${member.name} from your group map?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          const next = members.filter(m => m.id !== member.id);
          setMembers(next);
          void saveGroupMembers(next);
        },
      },
    ]);
  };

  const statusColor = (loc: MemberLocation | undefined) => {
    if (!loc || loc.status === 'loading') return colors.textSecondary;
    if (loc.status === 'live') return colors.safe;
    if (loc.status === 'stale') return colors.medium;
    return colors.danger;
  };

  const handleCall = (phone: string) => {
    const url = `tel:${phone}`;
    Linking.openURL(url).catch(() => {
      Alert.alert('Dialer Unavailable', 'Phone dialer is not available on this device.');
    });
  };

  const handleGroupCall = () => {
    if (contacts.length === 0) {
      Alert.alert('No Contacts', 'Add trusted contacts first to call your safety circle.');
      return;
    }
    const primary = contacts.find(c => c.isPrimary) || contacts[0];
    Alert.alert(
      'Call Primary Contact',
      `Dial ${primary.name} (${primary.phone}) now?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call Now', onPress: () => handleCall(primary.phone) },
      ]
    );
  };

  const handleGroupSMS = async () => {
    if (contacts.length === 0) {
      Alert.alert('No Contacts', 'Add trusted contacts first to send a group SMS.');
      return;
    }

    try {
      let locationMsg = '';
      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status === 'granted') {
        const location = await Location.getCurrentPositionAsync({});
        locationMsg = ` I am currently here: https://maps.google.com/?q=${location.coords.latitude},${location.coords.longitude}`;
      }

      const message = `GROUP UPDATE: I am safe and checking in with my trusted contacts.${locationMsg}`;
      const phoneNumbers = contacts.map(c => c.phone);

      const isAvailable = await SMS.isAvailableAsync();
      if (isAvailable) {
        await SMS.sendSMSAsync(phoneNumbers, message);
      } else {
        Alert.alert('SMS Unavailable', 'SMS is not available on this device.');
      }
    } catch {
      Alert.alert('Error', 'Failed to prepare the group SMS.');
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Safety Circle</Text>
          <TouchableOpacity
            onPress={() => router.push('/contacts')}
            style={styles.addIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Manage trusted contacts"
          >
            <FontAwesome5 name="user-plus" size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Trusted Contacts</Text>
            <Text style={styles.statValue}>{contacts.length}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Circle Status</Text>
            <Text style={[styles.statValue, { color: contacts.length > 0 ? colors.safe : colors.medium }]}>
              {contacts.length > 0 ? 'Ready' : 'No Contacts'}
            </Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Group Map</Text>
          <TouchableOpacity
            onPress={() => setAddOpen(true)}
            style={styles.addMemberBtn}
            accessibilityRole="button"
            accessibilityLabel="Add a group member by tracking link"
          >
            <FontAwesome5 name="map-marker-alt" size={12} color={colors.primary} />
            <Text style={styles.addMemberText}>Add Member</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.mapCard}>
          <GroupMap user={location.status === 'ready' ? location.coords : null} pins={pins} />
        </View>

        {members.length === 0 ? (
          <Text style={styles.mapHint}>
            Ask a friend to start Live Location Sharing in GuardianX and send you the link. Add it here to see them on the map.
          </Text>
        ) : (
          members.map(member => {
            const loc = locations[member.id];
            const status = loc?.status ?? 'loading';
            const detail =
              status === 'live' || status === 'stale'
                ? `Updated ${formatLastSeen(loc?.updatedAt)}`
                : status === 'ended'
                  ? 'Ask them to share a new link'
                  : status === 'unreachable'
                    ? 'Will retry automatically'
                    : '';
            return (
              <View key={member.id} style={styles.groupMemberRow}>
                <View style={[styles.statusDot, { backgroundColor: statusColor(loc) }]} />
                <View style={styles.memberInfo}>
                  <Text style={styles.memberName}>{member.name}</Text>
                  <Text style={styles.memberDetails}>
                    {memberStatusLabel[status]}
                    {detail ? ` · ${detail}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRemoveMember(member)}
                  style={styles.removeBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${member.name} from group`}
                >
                  <FontAwesome5 name="times" size={14} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            );
          })
        )}

        <Text style={[styles.sectionTitle, { marginTop: spacing.xl }]}>Contact Roster</Text>

        {contacts.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyText}>You haven&apos;t added any trusted contacts yet.</Text>
            <TouchableOpacity onPress={() => router.push('/contacts')} style={styles.emptyCta}>
              <Text style={styles.emptyCtaText}>Add Contact Now</Text>
            </TouchableOpacity>
          </View>
        ) : (
          contacts.map(contact => (
            <View key={contact.id} style={styles.memberCard}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{contact.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.memberInfo}>
                <Text style={styles.memberName}>
                  {contact.name}
                  {contact.isPrimary ? ' · Primary' : ''}
                </Text>
                <Text style={styles.memberDetails}>
                  {contact.phone}
                  {contact.relation ? ` · ${contact.relation}` : ''}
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
      </ScrollView>

      <View style={[styles.bottomActions, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
        <TouchableOpacity style={[styles.actionBtn, styles.callGroupBtn]} onPress={handleGroupCall}>
          <FontAwesome5 name="phone-volume" size={18} color={colors.white} />
          <Text style={styles.actionBtnText}>Call Primary</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.actionBtn, styles.smsGroupBtn]} onPress={() => void handleGroupSMS()}>
          <FontAwesome5 name="comment-alt" size={18} color={colors.white} />
          <Text style={styles.actionBtnText}>Group SMS</Text>
        </TouchableOpacity>
      </View>

      <FormModal
        visible={addOpen}
        title="Add Group Member"
        subtitle="Paste the live location link they shared from GuardianX (Share Location screen)."
        onClose={closeAdd}
        onSave={() => void handleAddMember()}
        saveLabel="Add to Map"
      >
        <TextField
          label="Name"
          icon="user"
          value={newName}
          onChangeText={t => {
            setNewName(t);
            setAddError(null);
          }}
          placeholder="e.g. Priya"
          maxLength={40}
        />
        <TextField
          label="Tracking link"
          icon="link"
          value={newLink}
          onChangeText={t => {
            setNewLink(t);
            setAddError(null);
          }}
          placeholder="https://…/track/…"
          autoCapitalize="none"
          autoCorrect={false}
          error={addError ?? undefined}
        />
      </FormModal>
    </View>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
    },
    content: {
      padding: layout.screenPadding,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.lg,
    },
    title: {
      fontSize: fontSize.h1,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    addIconBtn: {
      padding: 10,
      backgroundColor: c.primaryLight,
      borderRadius: radius.md,
    },
    statsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.xxl,
    },
    statBox: {
      flex: 1,
      backgroundColor: c.card,
      padding: spacing.md,
      borderRadius: radius.lg,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: c.border,
      ...s.subtle,
    },
    statLabel: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      marginBottom: 4,
      fontWeight: fontWeight.semibold,
    },
    statValue: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    sectionTitle: {
      fontSize: fontSize.large,
      fontWeight: fontWeight.bold,
      color: c.text,
      marginBottom: spacing.md,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    addMemberBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      backgroundColor: c.primaryLight,
      borderRadius: radius.round,
    },
    addMemberText: {
      color: c.primary,
      fontWeight: fontWeight.bold,
      fontSize: fontSize.small,
    },
    mapCard: {
      height: 240,
      borderRadius: radius.lg,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: spacing.md,
      ...s.subtle,
    },
    mapHint: {
      color: c.textSecondary,
      fontSize: fontSize.small,
      marginBottom: spacing.sm,
    },
    groupMemberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.lg,
      marginBottom: spacing.sm,
      borderWidth: 1,
      borderColor: c.border,
    },
    statusDot: {
      width: 12,
      height: 12,
      borderRadius: 6,
      marginRight: spacing.sm,
    },
    removeBtn: {
      padding: spacing.sm,
    },
    emptyWrap: {
      alignItems: 'center',
      marginTop: spacing.lg,
    },
    emptyText: {
      color: c.textSecondary,
      textAlign: 'center',
      fontSize: fontSize.body,
    },
    emptyCta: {
      marginTop: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      backgroundColor: c.primary,
      borderRadius: radius.md,
    },
    emptyCtaText: {
      color: c.white,
      fontWeight: fontWeight.bold,
    },
    memberCard: {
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
      marginRight: spacing.sm,
    },
    avatarText: {
      color: c.primary,
      fontWeight: fontWeight.bold,
      fontSize: fontSize.large,
    },
    memberInfo: {
      flex: 1,
    },
    memberName: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    memberDetails: {
      fontSize: fontSize.small,
      color: c.textSecondary,
      marginTop: 2,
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
    bottomActions: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      backgroundColor: c.background,
      borderTopWidth: 1,
      borderTopColor: c.border,
      gap: spacing.sm,
    },
    actionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.lg,
      gap: spacing.xs,
      ...s.subtle,
    },
    callGroupBtn: {
      backgroundColor: c.safe,
    },
    smsGroupBtn: {
      backgroundColor: c.primary,
    },
    actionBtnText: {
      color: c.white,
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
    },
  });
