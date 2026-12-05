import { palettes } from './theme';

// TRANSITIONAL: screens not yet moved to useTheme() still import `Colors`.
// The values come from theme.ts, so there is only one source of truth.
// This file is deleted in Phase 2 once every screen uses useTheme().
export const lightTheme = palettes.light;
export const darkTheme = palettes.dark;

// Light is the default theme (matches the design screenshots).
export let Colors = lightTheme;

export const setGlobalTheme = (theme: 'light' | 'dark') => {
  Colors = theme === 'dark' ? darkTheme : lightTheme;
};
