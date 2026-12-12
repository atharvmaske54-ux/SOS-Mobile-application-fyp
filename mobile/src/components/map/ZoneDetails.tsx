import { Modal, Pressable, Text, View } from 'react-native';
import { RiskZone } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, riskColors, spacing } from '../../constants/theme';
import { AppButton, Badge } from '../ui';

const PERIOD_TEXT = { day: 'Daytime ×1.0', evening: 'Sunset–21:00 ×1.15', night: '21:00–05:00 ×1.3' };

// Shows how a zone's score was calculated, step by step, so the user (and examiner)
// can see exactly why it has its colour.
export function ZoneDetails({ zone, onClose }: { zone: RiskZone | null; onClose: () => void }) {
  const { colors } = useTheme();
  if (!zone) return null;
  const tint = riskColors[zone.riskLevel];

  const rows: [string, string][] = [
    ['Weighted crime (W)', `${zone.weightedCrime}  (average ${zone.cityAverageW})`],
    ['Crime score', `${zone.crimeScore} / 100`],
    ['Surroundings score', `${zone.surroundingsScore} / 100`],
    ['0.7 × crime + 0.3 × surroundings', `${zone.baseScore}`],
    ['Time of day', PERIOD_TEXT[zone.timePeriod]],
    ['Final risk score', `${zone.riskScore} / 100`],
  ];

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' }} onPress={onClose} accessibilityLabel="Close zone details">
        <Pressable onPress={() => {}} style={{ backgroundColor: colors.card, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: spacing.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.xs }}>
            <Text style={{ flex: 1, fontSize: fontSize.title, fontWeight: fontWeight.bold, color: colors.text }} accessibilityRole="header">
              {zone.name}
            </Text>
            <Badge label={zone.riskLevel} color={tint.color} background={tint.bg} />
          </View>
          {zone.policeStation ? <Text style={{ color: colors.textSecondary, fontSize: fontSize.small, marginBottom: zone.reason ? spacing.xs : spacing.md }}>{zone.policeStation}</Text> : null}
          {zone.reason ? <Text style={{ color: colors.text, fontSize: fontSize.small, marginBottom: spacing.md }}>{zone.reason}</Text> : null}

          {rows.map(([label, value]) => (
            <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm }}>
              <Text style={{ color: colors.textSecondary, fontSize: fontSize.small, flexShrink: 1 }}>{label}</Text>
              <Text style={{ color: colors.text, fontSize: fontSize.small, fontWeight: fontWeight.semibold }}>{value}</Text>
            </View>
          ))}

          {zone.isSample ? (
            <Text style={{ color: colors.medium, fontSize: fontSize.caption, marginTop: spacing.sm }}>
              Sample data: these figures have not been checked against official records yet.
            </Text>
          ) : zone.source ? (
            <Text style={{ color: colors.textSecondary, fontSize: fontSize.caption, marginTop: spacing.sm }}>Source: {zone.source}</Text>
          ) : null}
          {/* Our rule: label anything approximate. Some zone centres are an area centre, not the station itself. */}
          {zone.locationSource?.startsWith('approx') ? (
            <Text style={{ color: colors.textSecondary, fontSize: fontSize.caption, marginTop: spacing.xs }}>
              Zone location is approximate ({zone.locationSource.replace(/^approx \(|\)$/g, '')}).
            </Text>
          ) : null}

          <AppButton title="Close" variant="secondary" size="medium" onPress={onClose} style={{ marginTop: spacing.md }} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
