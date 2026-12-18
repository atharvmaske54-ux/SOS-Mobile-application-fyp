import { useMemo } from 'react';
import { useThemeContext } from '../context/AppContext';
import { palettes, shadows, Palette, Shadows } from '../constants/theme';

// Returns the colours for the current light/dark setting.
// Reading them from React context (instead of a global variable) means every
// component re-renders by itself when the user toggles the theme.
// Reads only the small theme context, so a component re-renders when the theme changes,
// not every time a timer elsewhere in the app ticks.
export function useTheme() {
  const { theme } = useThemeContext();
  const colors = palettes[theme];
  // Same object for the same theme, so memoised children are not redrawn for nothing.
  return useMemo(() => ({ theme, colors, shadows: shadows(colors), isDark: theme === 'dark' }), [theme, colors]);
}

// Runs a screen's makeStyles(colors, shadows) and re-runs it only when the theme changes.
// makeStyles should return StyleSheet.create({...}). Usage: const styles = useThemedStyles(makeStyles);
export function useThemedStyles<T>(factory: (c: Palette, s: Shadows) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors, shadows(colors)), [colors, factory]);
}
