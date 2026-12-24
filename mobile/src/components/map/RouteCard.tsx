import { Pressable, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { SafeRoute, RouteLabel } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, riskColors, spacing } from '../../constants/theme';
import { BAND_COLOR, BAND_TEXT, LEVEL_TEXT } from '../../logic/riskText';
import { formatDistance } from '../../logic/navigation';
import { AppButton, Badge } from '../ui';

const LABEL_ICON: Record<RouteLabel, 'shield-alt' | 'bolt' | 'star'> = { Safest: 'shield-alt', Fastest: 'bolt', Recommended: 'star' };

type Props = { route: SafeRoute; selected: boolean; onSelect: () => void; onStart: () => void };

// One route option: its labels, time and distance, risk, the rule-based reason, and Start.
export function RouteCard({ route, selected, onSelect, onStart }: Props) {
  const { colors, shadows } = useTheme();
  const risk = riskColors[route.riskLevel];
  // Outside our 99 zones we have no data, so we do not claim "Mostly safe" there.
  const levelText = route.zonesCrossed.length ? LEVEL_TEXT[route.riskLevel] : 'No data';
  // Red stretches first, at most three, so the card stays short.
  const stretches = [...(route.stretches ?? [])].sort((a, b) => Number(b.band === 'care') - Number(a.band === 'care')).slice(0, 3);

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
        accessibilityLabel={`${route.labels.join(' and ')} route, ${route.durationMin} minutes, ${route.summary ?? levelText}`}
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
              {route.distanceKm} km
            </Text>
          </View>
          <Badge label={levelText} color={risk.color} background={risk.bg} />
        </View>

        {route.summary ? <Text style={{ fontSize: fontSize.small, fontWeight: fontWeight.semibold, color: colors.text, marginTop: spacing.xs }}>{route.summary}</Text> : null}

        {/* One helpful tip for each stretch that needs some care (selected card only). */}
        {selected ? stretches.map(s => (
          <View key={s.startM} style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 5, backgroundColor: BAND_COLOR[s.band] }} />
            <Text style={{ flex: 1, fontSize: fontSize.small, color: colors.textSecondary }}>
              {BAND_TEXT[s.band]} · {s.areaName} ({formatDistance(s.lengthM)}){'\n'}{s.tip}
            </Text>
          </View>
        )) : null}

        {/* Full reason only on the selected card, to keep the list short on small phones. */}
        {selected ? <Text style={{ fontSize: fontSize.small, color: colors.text, marginTop: spacing.sm, lineHeight: 20 }}>{route.explanation}</Text> : null}
      </Pressable>

      {selected ? <AppButton title="Start" icon="location-arrow" size="medium" onPress={onStart} style={{ marginTop: spacing.sm }} /> : null}
    </View>
  );
}
