import { useMemo } from 'react';
import { useAppContext } from '../context/AppContext';
import { palettes, shadows, Palette, Shadows } from '../constants/theme';

// Returns the colours for the current light/dark setting.
// Reading them from React context (instead of a global variable) means every
// component re-renders by itself when the user toggles the theme.
export function useTheme() {
  const { theme } = useAppContext();
  const colors = palettes[theme];
  return { colors, shadows: shadows(colors), isDark: theme === 'dark' };
}

// Runs a screen's makeStyles(colors, shadows) and re-runs it only when the theme changes.
// makeStyles should return StyleSheet.create({...}). Usage: const styles = useThemedStyles(makeStyles);
export function useThemedStyles<T>(factory: (c: Palette, s: Shadows) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors, shadows(colors)), [colors, factory]);
}
