// src/theme/ThemeContext.tsx
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, ColorSchemeName, StatusBar } from 'react-native';
import * as Keychain from 'react-native-keychain';

export const BRAND = {
  navy: '#0F2942',
  emerald: '#10A37F',
  emeraldDark: '#0D8A6A',
  emeraldLight: '#14B890',
  emeraldSoft: '#ECFDF5',
  emeraldDarkSoft: '#064E3B',
} as const;

export interface ThemeColors {
  mode: 'light' | 'dark';
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceSubtle: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderLight: string;
  input: string;
  inputBg: string;
  inputBorder: string;
  card: string;
  cardBorder: string;
  primary: string;
  primaryDark: string;
  primaryLight: string;
  primaryPressed: string;
  accent: string;
  accentMuted: string;
  success: string;
  successLight: string;
  warning: string;
  warningLight: string;
  error: string;
  danger: string;
  dangerLight: string;
  disabled: string;
  navigation: string;
  overlay: string;
  modalOverlay: string;
  onPrimary: string;
}

export const lightColors: ThemeColors = {
  mode: 'light',
  background: '#F4F7F9',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF4F8',
  surfaceSubtle: '#F1F5F9',
  text: '#0F2942',
  textSecondary: '#64748B',
  textMuted: '#94A3B8',
  border: '#E2E8F0',
  borderLight: '#EDF2F7',
  input: '#FFFFFF',
  inputBg: '#FFFFFF',
  inputBorder: '#E2E8F0',
  card: '#FFFFFF',
  cardBorder: '#E2E8F0',
  primary: BRAND.emerald,
  primaryDark: BRAND.emeraldDark,
  primaryLight: BRAND.emeraldSoft,
  primaryPressed: BRAND.emeraldDark,
  accent: BRAND.emerald,
  accentMuted: BRAND.emeraldSoft,
  success: '#059669',
  successLight: BRAND.emeraldSoft,
  warning: '#B7791F',
  warningLight: '#FEF3C7',
  error: '#C53030',
  danger: '#DC2626',
  dangerLight: '#FEE2E2',
  disabled: '#AAB7C4',
  navigation: '#FFFFFF',
  overlay: 'rgba(15, 41, 66, 0.52)',
  modalOverlay: 'rgba(15, 41, 66, 0.60)',
  onPrimary: '#FFFFFF',
};

export const darkColors: ThemeColors = {
  mode: 'dark',
  background: '#09131E',
  surface: '#112031',
  surfaceMuted: '#172A40',
  surfaceSubtle: '#1C344D',
  text: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  border: '#1E354F',
  borderLight: '#2A4666',
  input: '#172A40',
  inputBg: '#172A40',
  inputBorder: '#1E354F',
  card: '#112031',
  cardBorder: '#1E354F',
  primary: BRAND.emerald,
  primaryDark: BRAND.emeraldDark,
  primaryLight: '#172A40',
  primaryPressed: BRAND.emeraldLight,
  accent: BRAND.emerald,
  accentMuted: BRAND.emeraldDarkSoft,
  success: '#34D399',
  successLight: BRAND.emeraldDarkSoft,
  warning: '#F0B85B',
  warningLight: '#3D2F14',
  error: '#FF8C8C',
  danger: '#F87171',
  dangerLight: '#3F1A1A',
  disabled: '#62778B',
  navigation: '#0D1D2D',
  overlay: 'rgba(0, 0, 0, 0.70)',
  modalOverlay: 'rgba(0, 0, 0, 0.80)',
  onPrimary: '#FFFFFF',
};

export type ThemePreference = 'light' | 'dark' | 'system';

export interface ThemeContextType {
  colors: ThemeColors;
  preference: ThemePreference;
  resolvedMode: 'light' | 'dark';
  isDark: boolean;
  ready: boolean;
  setPreference: (next: ThemePreference) => Promise<void>;
}

const THEME_SERVICE = 'com.raftaarflow.pos.theme';

const defaultContextValue: ThemeContextType = {
  colors: lightColors,
  preference: 'light',
  resolvedMode: 'light',
  isDark: false,
  ready: false,
  setPreference: async () => {},
};

const ThemeContext = createContext<ThemeContextType>(defaultContextValue);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [systemScheme, setSystemScheme] = useState<ColorSchemeName | null>(Appearance.getColorScheme());
  const [preference, setPreferenceState] = useState<ThemePreference>('light');
  const [ready, setReady] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        if (Keychain && typeof Keychain.getGenericPassword === 'function') {
          const saved = await Keychain.getGenericPassword({ service: THEME_SERVICE });
          if (isMounted && saved && ['light', 'dark', 'system'].includes(saved.password)) {
            setPreferenceState(saved.password as ThemePreference);
          }
        }
      } catch (error: any) {
        console.warn('Theme preference could not be restored:', error?.message || error);
      } finally {
        if (isMounted) setReady(true);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => setSystemScheme(colorScheme));
    return () => subscription.remove();
  }, []);

  const setPreference = useCallback(async (next: ThemePreference) => {
    if (!['light', 'dark', 'system'].includes(next)) return;
    setPreferenceState(next);
    try {
      if (Keychain && typeof Keychain.setGenericPassword === 'function') {
        await Keychain.setGenericPassword('theme', next, { service: THEME_SERVICE });
      }
    } catch (error: any) {
      console.warn('Theme preference could not be saved:', error?.message || error);
    }
  }, []);

  const resolvedMode: 'light' | 'dark' =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const isDark = resolvedMode === 'dark';
  const colors = isDark ? darkColors : lightColors;

  const value = useMemo(
    () => ({ colors, preference, resolvedMode, isDark, ready, setPreference }),
    [colors, preference, resolvedMode, isDark, ready, setPreference]
  );

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar
        barStyle={resolvedMode === 'dark' ? 'light-content' : 'dark-content'}
      />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextType {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return value;
}
