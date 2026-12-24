// GuardianX design tokens: the single source for every colour and size in the app.
// All values are copied from the existing screens so the app looks exactly the same.
// Screens read colours through useTheme() so light/dark switching re-renders correctly.

export const palettes = {
  light: {
    primary: '#36064D',
    primaryLight: 'rgba(54, 6, 77, 0.1)',
    primaryMedium: 'rgba(54, 6, 77, 0.3)',
    safe: '#76D2DB',
    safeLight: 'rgba(118, 210, 219, 0.15)',
    safeMedium: 'rgba(118, 210, 219, 0.4)',
    danger: '#DA4848',
    dangerLight: 'rgba(218, 72, 72, 0.15)',
    dangerMedium: 'rgba(218, 72, 72, 0.4)',
    medium: '#F59E0B',
    mediumLight: 'rgba(245, 158, 11, 0.15)',
    background: '#F7F6E5',
    card: '#FFFFFF',
    text: '#36064D',
    textSecondary: '#6B7280',
    border: '#E5E7EB',
    white: '#FFFFFF',
    // Previously hard-coded in screens, now named here.
    shadow: '#000000',
    overlay: 'rgba(0, 0, 0, 0.5)',
    inputBorder: 'rgba(0, 0, 0, 0.05)',
    google: '#DB4437',
  },
  dark: {
    primary: '#BB86FC',
    primaryLight: 'rgba(187, 134, 252, 0.15)',
    primaryMedium: 'rgba(187, 134, 252, 0.3)',
    safe: '#03DAC5',
    safeLight: 'rgba(3, 218, 197, 0.15)',
    safeMedium: 'rgba(3, 218, 197, 0.4)',
    danger: '#FF0266',
    dangerLight: 'rgba(255, 2, 102, 0.15)',
    dangerMedium: 'rgba(255, 2, 102, 0.4)',
    medium: '#FFB74D',
    mediumLight: 'rgba(255, 183, 77, 0.15)',
    background: '#121212',
    card: '#1E1E1E',
    text: '#FFFFFF',
    textSecondary: '#A0A0A0',
    border: '#333333',
    white: '#FFFFFF',
    shadow: '#000000',
    overlay: 'rgba(0, 0, 0, 0.5)',
    inputBorder: 'rgba(0, 0, 0, 0.05)',
    google: '#DB4437',
  },
};

export type ThemeName = keyof typeof palettes;
export type Palette = typeof palettes.light;

// Risk-level colours (Low green, Medium amber, High orange, Critical red). Same in light and dark
// so a "Critical" zone always looks the same to the user.
export const riskColors = {
  Low: { color: '#16A34A', bg: '#DCFCE7', border: '#22C55E' },
  Medium: { color: '#D97706', bg: '#FEF3C7', border: '#F59E0B' },
  High: { color: '#EA580C', bg: '#FFEDD5', border: '#F97316' },
  Critical: { color: '#DC2626', bg: '#FEE2E2', border: '#EF4444' },
} as const;

// Safe Spots on the map: each type has its own icon and colour (none of the risk colours).
export const safeSpotStyle = {
  police: { icon: 'shield-alt', color: '#2563EB', label: 'Police' },
  hospital: { icon: 'plus', color: '#DB2777', label: 'Hospital' },
  open_late: { icon: 'store', color: '#0D9488', label: 'Open late' },
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  round: 999,
} as const;

export const fontSize = {
  caption: 12,
  small: 14,
  body: 16,
  large: 18,
  title: 20,
  heading: 22,
  h2: 24,
  h1: 28,
  timer: 48,
  display: 42,
} as const;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  heavy: '800',
  black: '900',
} as const;

export const layout = {
  // One padding value for every screen (see the Phase 1 notes).
  screenPadding: spacing.md,
  // Height of the main buttons and inputs on the login screen.
  controlHeight: 60,
  // Accessibility minimum for anything tappable.
  minTouch: 44,
  iconSize: 20,
} as const;

// Shadows only need the shadow colour, so they are built from the palette.
export const shadows = (c: Palette) => ({
  // Home cards, tiles and action rows.
  card: {
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 4,
  },
  // Inputs and smaller list rows.
  subtle: {
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 2,
  },
  // Primary buttons and the logo tile glow in the primary colour.
  primaryGlow: {
    shadowColor: c.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  dangerGlow: {
    shadowColor: c.danger,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
});

export type Shadows = ReturnType<typeof shadows>;
