import { Modal, Pressable, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { SafeSpot } from '../../types';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, safeSpotStyle, spacing } from '../../constants/theme';
import { formatDistance } from '../../logic/navigation';
import { AppButton } from '../ui';

type Props = { spot: SafeSpot | null; distanceM: number | null; onRoute: (spot: SafeSpot) => void; onClose: () => void };

// Name, type and distance of a tapped Safe Spot, with a "Route here" button.
export function SpotDetails({ spot, distanceM, onRoute, onClose }: Props) {
  const { colors } = useTheme();
  if (!spot) return null;
  const look = safeSpotStyle[spot.type];
  const small = { color: colors.textSecondary, fontSize: fontSize.small } as const;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' }} onPress={onClose} accessibilityLabel="Close safe spot details">
        <Pressable onPress={() => {}} style={{ backgroundColor: colors.card, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: spacing.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: look.color, justifyContent: 'center', alignItems: 'center' }}>
              <FontAwesome5 name={look.icon} size={17} color={colors.white} solid />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: fontSize.title, fontWeight: fontWeight.bold, color: colors.text }} accessibilityRole="header">{spot.name}</Text>
              <Text style={small}>{spot.label}{distanceM !== null ? ` · ${formatDistance(distanceM)} away` : ''}</Text>
            </View>
          </View>
          {spot.hours ? <Text style={[small, { marginTop: spacing.sm }]}>Hours: {spot.hours} (may have changed)</Text> : null}
          <Text style={{ color: colors.textSecondary, fontSize: fontSize.caption, marginTop: spacing.xs }}>Source: OpenStreetMap</Text>
          <AppButton title="Route here" icon="directions" size="medium" onPress={() => onRoute(spot)} style={{ marginTop: spacing.md }} />
          <AppButton title="Close" variant="secondary" size="medium" onPress={onClose} style={{ marginTop: spacing.sm }} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
