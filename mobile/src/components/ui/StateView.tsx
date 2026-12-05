import { ComponentProps } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { fontSize, fontWeight, spacing } from '../../constants/theme';
import { AppButton } from './AppButton';

type Props =
  | { state: 'loading'; message?: string }
  | {
      state: 'empty' | 'error';
      message: string;
      icon?: ComponentProps<typeof FontAwesome5>['name'];
      // Button under the message: "Try again" on errors, "Add contact" on empty lists...
      actionLabel?: string;
      onAction?: () => void;
    };

// One component for the loading / empty / error states every screen needs,
// so they look the same everywhere and are never forgotten.
export function StateView(props: Props) {
  const { colors } = useTheme();

  if (props.state === 'loading') {
    return (
      <View style={{ alignItems: 'center', paddingVertical: spacing.xxl }} accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={colors.primary} />
        {props.message ? <Text style={{ color: colors.textSecondary, marginTop: spacing.sm, fontSize: fontSize.small }}>{props.message}</Text> : null}
      </View>
    );
  }

  const isError = props.state === 'error';
  const icon = props.icon ?? (isError ? 'exclamation-triangle' : 'inbox');

  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.md }} accessibilityLiveRegion="polite">
      <FontAwesome5 name={icon} size={36} color={isError ? colors.danger : colors.textSecondary} />
      <Text style={{ color: isError ? colors.danger : colors.textSecondary, fontSize: fontSize.body, fontWeight: fontWeight.semibold, textAlign: 'center', marginTop: spacing.sm }}>
        {props.message}
      </Text>
      {props.actionLabel && props.onAction ? (
        <AppButton title={props.actionLabel} onPress={props.onAction} size="medium" variant={isError ? 'danger' : 'primary'} style={{ marginTop: spacing.md, alignSelf: 'stretch' }} />
      ) : null}
    </View>
  );
}
