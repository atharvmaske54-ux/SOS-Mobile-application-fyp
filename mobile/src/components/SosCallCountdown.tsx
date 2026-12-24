import { useEffect, useState } from 'react';
import { Alert, Modal, Text, View } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { CallEvent, cancelCall, onCall } from '../services/sosCallService';
import { fontSize, fontWeight, radius, spacing } from '../constants/theme';
import { AppButton } from './ui';

// "Calling ... in 5 seconds" inside the app. Native code does the counting; this only shows it.
// While the floating bubble is on, the bubble's own card is used instead.
export function SosCallCountdown() {
  const { colors } = useTheme();
  const [call, setCall] = useState<CallEvent | null>(null);

  useEffect(
    () =>
      onCall(event => {
        setCall(event.active && !event.onOverlay ? event : null);
        // Problems (no SIM, no permission ...) are also shown here, not only in the notification.
        if (!event.active && !event.onOverlay && event.title?.endsWith('Call not made')) Alert.alert(event.title, event.text);
      }),
    [],
  );

  return (
    <Modal visible={call !== null} transparent animationType="fade" onRequestClose={cancelCall}>
      <View style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.xl }}>
        <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, padding: spacing.xl }}>
          <Text accessibilityLiveRegion="polite" style={{ fontSize: fontSize.title, fontWeight: fontWeight.bold, color: colors.danger, textAlign: 'center', marginBottom: spacing.xl }}>
            {call?.text} in {call?.secondsLeft} seconds
          </Text>
          <AppButton title="Cancel call" icon="times-circle" variant="danger" onPress={() => cancelCall()} />
        </View>
      </View>
    </Modal>
  );
}
