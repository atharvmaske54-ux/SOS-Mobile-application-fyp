import { useState } from 'react';
import { Alert, FlatList, RefreshControl, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, FormModal, IconButton, PersonRow, StateView, TextField } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useForm } from '../hooks/useForm';
import { useTheme } from '../hooks/useTheme';
import { openDialer } from '../services/sosCallService';
import { formatPhone, validateName, validatePhone } from '../utils/validation';
import { EmergencyContact } from '../types';
import { fontSize, fontWeight, layout, spacing } from '../constants/theme';

export default function ContactsScreen() {
  const { colors } = useTheme();
  const { contacts, contactsStatus, contactsError, reloadContacts, addContact, editContact, removeContact, makePrimaryContact } = useAppContext();

  const [editing, setEditing] = useState<EmergencyContact | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [wantsPrimary, setWantsPrimary] = useState(false);
  const form = useForm({ name: '', phone: '', relation: '' }, { name: validateName, phone: validatePhone });

  const openForm = (contact: EmergencyContact | null) => {
    form.reset();
    if (contact) form.setValues({ name: contact.name, phone: contact.phone, relation: contact.relation });
    setEditing(contact);
    setWantsPrimary(contact?.isPrimary ?? contacts.length === 0);
    setFormOpen(true);
  };

  const save = async () => {
    if (!form.validate()) return;
    setSaving(true);
    // A new contact is made primary by the server in the same request; an existing one needs a second call.
    const result = editing ? await editContact(editing.id, form.values) : await addContact({ ...form.values, isPrimary: wantsPrimary });
    const needsPrimary = result.ok && editing && wantsPrimary && !editing.isPrimary;
    const primaryResult = needsPrimary ? await makePrimaryContact(editing.id) : result;
    setSaving(false);
    if (!result.ok) Alert.alert('Could not save contact', result.error);
    else if (!primaryResult.ok) Alert.alert('Saved, but could not make primary', primaryResult.error);
    else setFormOpen(false);
  };

  const confirmDelete = (contact: EmergencyContact) =>
    Alert.alert('Delete contact?', `${contact.name} will no longer receive your SOS alerts.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const result = await removeContact(contact.id);
          if (result.ok) setFormOpen(false);
          else Alert.alert('Could not delete', result.error);
        },
      },
    ]);

  const call = (phone: string) =>
    void openDialer(phone).then(problem => problem && Alert.alert('Call not made', problem));

  const onRefresh = async () => {
    setRefreshing(true);
    await reloadContacts();
    setRefreshing(false);
  };

  const renderBody = () => {
    if (contactsStatus === 'loading' && contacts.length === 0) return <StateView state="loading" message="Loading your contacts…" />;
    if (contactsStatus === 'error' && contacts.length === 0) {
      return <StateView state="error" message={contactsError ?? 'Could not load contacts.'} actionLabel="Try again" onAction={reloadContacts} />;
    }
    return (
      <FlatList
        data={contacts}
        keyExtractor={item => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
        contentContainerStyle={{ paddingBottom: spacing.xxxl, flexGrow: 1 }}
        ListHeaderComponent={
          // Shown when the list is the saved copy because the server could not be reached.
          contactsError ? (
            <Text style={{ color: colors.danger, fontSize: fontSize.small, marginBottom: spacing.sm }}>
              {contactsError} Showing your saved contacts.
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <StateView
            state="empty"
            icon="user-friends"
            message="No trusted contacts yet. Add at least one person who should get your SOS alerts."
          />
        }
        renderItem={({ item }) => (
          <PersonRow
            name={item.name}
            detail={[formatPhone(item.phone), item.relation].filter(Boolean).join(' · ')}
            tag={item.isPrimary ? 'Primary' : undefined}
            trailing={
              <View style={{ flexDirection: 'row' }}>
                <IconButton icon="phone" color={colors.safe} onPress={() => call(item.phone)} accessibilityLabel={`Call ${item.name}`} />
                <IconButton icon="edit" onPress={() => openForm(item)} accessibilityLabel={`Edit ${item.name}`} />
              </View>
            }
          />
        )}
      />
    );
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background, padding: layout.screenPadding }}>
      <AppButton title="Add Trusted Contact" icon="user-plus" size="medium" onPress={() => openForm(null)} style={{ marginBottom: spacing.lg }} />
      {renderBody()}

      <FormModal
        visible={formOpen}
        title={editing ? 'Edit Contact' : 'Add Contact'}
        onClose={() => setFormOpen(false)}
        onSave={save}
        saveLabel={editing ? 'Save' : 'Add'}
        saving={saving}
      >
        <TextField icon="user" placeholder="Name" value={form.values.name} onChangeText={form.setField('name')} error={form.errors.name} />
        <TextField
          icon="phone"
          placeholder="Phone Number"
          keyboardType="phone-pad"
          value={form.values.phone}
          onChangeText={form.setField('phone')}
          error={form.errors.phone}
        />
        <TextField icon="heart" placeholder="Relation (e.g. Mother, Friend)" value={form.values.relation} onChangeText={form.setField('relation')} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
          <View style={{ flex: 1, marginRight: spacing.sm }}>
            <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.semibold, color: colors.text }}>Primary contact</Text>
            <Text style={{ fontSize: fontSize.caption, color: colors.textSecondary }}>Listed first and called first in an emergency.</Text>
          </View>
          <Switch
            value={wantsPrimary}
            onValueChange={setWantsPrimary}
            // You can't un-set the primary directly: choose another contact as primary instead.
            disabled={!!editing?.isPrimary || contacts.length === 0}
            trackColor={{ false: colors.border, true: colors.safe }}
            accessibilityLabel="Primary contact"
          />
        </View>
        {editing ? (
          <AppButton title="Delete Contact" icon="trash" variant="outlineDanger" size="medium" onPress={() => confirmDelete(editing)} style={{ marginBottom: spacing.md }} />
        ) : null}
      </FormModal>
    </SafeAreaView>
  );
}
