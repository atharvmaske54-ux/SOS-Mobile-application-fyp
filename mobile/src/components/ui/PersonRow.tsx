import { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '../../constants/theme';

type Props = {
  name: string;
  detail?: string;
  // Small tag after the name, e.g. "Primary".
  tag?: string;
  // Buttons on the right (Call, Edit, Delete...).
  trailing?: ReactNode;
};

// Avatar-initial row used for trusted contacts and group members.
// Before, SOS, Contacts and Group each had their own copy of this layout.
export function PersonRow({ name, detail, tag, trailing }: Props) {
  const { colors, shadows } = useTheme();
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, padding: spacing.md, borderRadius: radius.lg, marginBottom: spacing.sm },
        shadows.subtle,
      ]}
    >
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primaryLight, justifyContent: 'center', alignItems: 'center', marginRight: spacing.md }}>
        <Text style={{ fontSize: fontSize.large, fontWeight: fontWeight.bold, color: colors.primary }}>{initial}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs }}>
          <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: colors.text, flexShrink: 1 }} numberOfLines={1}>
            {name}
          </Text>
          {tag ? (
            <Text style={{ fontSize: fontSize.caption, fontWeight: fontWeight.bold, color: colors.primary, backgroundColor: colors.primaryLight, paddingHorizontal: spacing.xs, paddingVertical: 2, borderRadius: radius.sm, overflow: 'hidden' }}>
              {tag}
            </Text>
          ) : null}
        </View>
        {detail ? <Text style={{ fontSize: fontSize.small, color: colors.textSecondary, marginTop: spacing.xxs }}>{detail}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}
