import { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';
import { AppButton } from './AppButton';

type Props = {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSave: () => void;
  saveLabel?: string;
  saving?: boolean;
  children: ReactNode;
};

// Centred card with a form and Cancel / Save buttons, used for every edit dialog.
// onRequestClose makes the Android back button close the dialog instead of the screen.
export function FormModal({ visible, title, subtitle, onClose, onSave, saveLabel = 'Save', saving, children }: Props) {
  const { colors } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        {/* Tapping the dark background also closes the dialog. */}
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close dialog"
          style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg }}
        >
          <Pressable onPress={() => {}} style={{ backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.xl, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
            <Text style={{ fontSize: fontSize.title, fontWeight: fontWeight.bold, color: colors.text, marginBottom: subtitle ? spacing.xs : spacing.md }} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={{ fontSize: fontSize.small, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 20 }}>{subtitle}</Text> : null}
            {children}
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs }}>
              <AppButton title="Cancel" variant="secondary" size="medium" onPress={onClose} disabled={saving} style={{ flex: 1 }} />
              <AppButton title={saveLabel} size="medium" onPress={onSave} loading={saving} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
