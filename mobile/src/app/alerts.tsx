import { useCallback, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, StateView } from '../components/ui';
import { useTheme } from '../hooks/useTheme';
import { clearRiskAlerts, getRiskAlerts } from '../services/alertHistoryService';
import { RiskAlert } from '../types';
import { LEVEL_TEXT } from '../logic/riskText';
import { fontSize, fontWeight, layout, radius, riskColors, spacing } from '../constants/theme';

// History of risk-zone warnings (feature 5). Alerts are added by the 200 m zone check in Phase 4.
export default function AlertsScreen() {
  const { colors, shadows } = useTheme();
  const [alerts, setAlerts] = useState<RiskAlert[] | null>(null);

  // Reload every time the screen opens so new alerts appear.
  useFocusEffect(
    useCallback(() => {
      getRiskAlerts().then(setAlerts);
    }, [])
  );

  const confirmClear = () =>
    Alert.alert('Clear alert history?', 'This removes all saved risk-zone alerts from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: async () => (await clearRiskAlerts(), setAlerts([])) },
    ]);

  if (alerts === null) return <StateView state="loading" />;

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background, padding: layout.screenPadding }}>
      <FlatList
        data={alerts}
        keyExtractor={a => a.id}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.xxxl }}
        ListEmptyComponent={
          <StateView
            state="empty"
            icon="bell"
            message="No risk alerts yet. GuardianX warns you here when you come near an area where it helps to take care."
          />
        }
        renderItem={({ item }) => {
          const tint = riskColors[item.riskLevel];
          return (
            <View
              style={[
                { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, borderLeftWidth: 4, borderLeftColor: tint.border },
                shadows.subtle,
              ]}
            >
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: tint.bg, justifyContent: 'center', alignItems: 'center', marginRight: spacing.sm }}>
                <FontAwesome5 name="exclamation-triangle" size={16} color={tint.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: colors.text }}>{item.zoneName}</Text>
                <Text style={{ fontSize: fontSize.small, color: colors.textSecondary, marginTop: 2 }}>
                  {LEVEL_TEXT[item.riskLevel]} · {Math.round(item.distanceMeters)} m away · {new Date(item.timestamp).toLocaleString()}
                </Text>
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          alerts.length ? <AppButton title="Clear History" variant="outlineDanger" size="medium" onPress={confirmClear} style={{ marginTop: spacing.sm }} /> : null
        }
      />
    </SafeAreaView>
  );
}
