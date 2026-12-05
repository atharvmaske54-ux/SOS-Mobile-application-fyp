import { Pressable, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { SafeRoute, RouteLabel } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, riskColors, spacing } from '../../constants/theme';
import { AppButton, Badge } from '../ui';

const LABEL_ICON: Record<RouteLabel, 'shield-alt' | 'bolt' | 'star'> = { Safest: 'shield-alt', Fastest: 'bolt', Recommended: 'star' };

type Props = { route: SafeRoute; selected: boolean; onSelect: () => void; onStart: () => void };

// One route option: its labels, time and distance, risk, the rule-based reason, and Start.
export function RouteCard({ route, selected, onSelect, onStart }: Props) {
  const { colors, shadows } = useTheme();
  const risk = riskColors[route.riskLevel];

  // Only the summary is pressable (to select the route); the Start button sits outside it,
  // because a button inside another button confuses screen readers.
  return (
    <View
      style={[
        { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 2, borderColor: selected ? colors.primary : 'transparent' },
        shadows.subtle,
      ]}
    >
      <Pressable
        onPress={onSelect}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${route.labels.join(' and ')} route, ${route.durationMin} minutes, ${route.riskLevel} risk`}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.xs }}>
          {route.labels.map(label => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primaryLight, paddingHorizontal: spacing.xs, paddingVertical: 3, borderRadius: radius.sm }}>
              <FontAwesome5 name={LABEL_ICON[label]} size={10} color={colors.primary} style={{ marginRight: spacing.xxs }} />
              <Text style={{ fontSize: fontSize.caption, fontWeight: fontWeight.bold, color: colors.primary }}>{label}</Text>
            </View>
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: fontSize.title, fontWeight: fontWeight.heavy, color: colors.text }}>{route.durationMin} min</Text>
            <Text style={{ fontSize: fontSize.small, color: colors.textSecondary }}>
              {route.distanceKm} km · {route.zonesCrossed.length} risk zone{route.zonesCrossed.length === 1 ? '' : 's'}
            </Text>
          </View>
          <Badge label={`${route.riskLevel} · ${route.routeRisk}`} color={risk.color} background={risk.bg} />
        </View>

        {/* Full reason only on the selected card, to keep the list short on small phones. */}
        {selected ? <Text style={{ fontSize: fontSize.small, color: colors.text, marginTop: spacing.sm, lineHeight: 20 }}>{route.explanation}</Text> : null}
      </Pressable>

      {selected ? <AppButton title="Start in Google Maps" icon="location-arrow" size="medium" onPress={onStart} style={{ marginTop: spacing.sm }} /> : null}
    </View>
  );
}
