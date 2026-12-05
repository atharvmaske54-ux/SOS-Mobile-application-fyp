import { ComponentProps, useState } from 'react';
import { Pressable, Text, TextInput, TextInputProps, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, layout, radius, spacing } from '../../constants/theme';

type Props = TextInputProps & {
  icon?: ComponentProps<typeof FontAwesome5>['name'];
  label?: string;
  // Shown in red under the field; also turns the border red.
  error?: string;
  // Adds an eye button that shows/hides the text (password fields).
  secureToggle?: boolean;
};

// The rounded input with a leading icon from the login/register screens,
// plus a label and an inline error message for validation.
export function TextField({ icon, label, error, secureToggle, style, ...inputProps }: Props) {
  const { colors, shadows } = useTheme();
  const [hidden, setHidden] = useState(true);

  return (
    <View style={{ marginBottom: spacing.md }}>
      {label ? (
        <Text style={{ fontSize: fontSize.body, fontWeight: fontWeight.bold, color: colors.text, marginBottom: spacing.sm }}>{label}</Text>
      ) : null}
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.card,
            borderRadius: radius.lg,
            paddingHorizontal: spacing.lg,
            height: layout.controlHeight,
            borderWidth: 1,
            borderColor: error ? colors.danger : colors.inputBorder,
          },
          shadows.subtle,
        ]}
      >
        {icon ? (
          <FontAwesome5 name={icon} size={18} color={colors.textSecondary} style={{ marginRight: spacing.md, width: 20, textAlign: 'center' }} />
        ) : null}
        <TextInput
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel={label ?? inputProps.placeholder}
          style={[{ flex: 1, height: '100%', fontSize: fontSize.body, color: colors.text, fontWeight: fontWeight.medium }, style]}
          {...inputProps}
          secureTextEntry={secureToggle ? hidden : inputProps.secureTextEntry}
        />
        {secureToggle ? (
          <Pressable
            onPress={() => setHidden(h => !h)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            style={{ minWidth: layout.minTouch, minHeight: layout.minTouch, justifyContent: 'center', alignItems: 'flex-end' }}
          >
            <FontAwesome5 name={hidden ? 'eye' : 'eye-slash'} size={16} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text style={{ color: colors.danger, fontSize: fontSize.caption, marginTop: spacing.xxs, marginLeft: spacing.xxs }} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
