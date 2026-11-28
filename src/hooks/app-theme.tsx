import { createContext, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance, Platform, useColorScheme as useSystemColorScheme } from 'react-native';
import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';

export type AppColorScheme = 'light' | 'dark';

type AppThemeContextValue = {
  colorScheme: AppColorScheme;
  setColorScheme: (scheme: AppColorScheme) => void;
  textSize: 'Small' | 'Standard' | 'Large';
  setTextSize: (size: 'Small' | 'Standard' | 'Large') => void;
  language: 'English' | 'Hindi';
  setLanguage: (language: 'English' | 'Hindi') => void;
};

const AppThemeContext = createContext<AppThemeContextValue | null>(null);
const THEME_STORAGE_KEY = 'gwalior-app-color-scheme';
const TEXT_SIZE_STORAGE_KEY = 'gwalior-app-text-size';
const LANGUAGE_STORAGE_KEY = 'gwalior-app-language';
let activeColorScheme: AppColorScheme = 'light';
let activeTextScale = 1;

export function AppThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useSystemColorScheme();
  const [colorScheme, setColorScheme] = useState<AppColorScheme>('light');
  const [textSize, setTextSize] = useState<AppThemeContextValue['textSize']>('Standard');
  const [language, setLanguage] = useState<AppThemeContextValue['language']>('English');
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const settingsLoadCompleted = useRef(false);

  useEffect(() => {
    if (settingsLoadCompleted.current) return;
    let active = true;

    async function loadSettings() {
      try {
        let savedScheme: string | null = null;
        let savedTextSize: string | null = null;
        let savedLanguage: string | null = null;

        if (Platform.OS === 'web') {
          if (typeof localStorage !== 'undefined') {
            savedScheme = localStorage.getItem(THEME_STORAGE_KEY);
            savedTextSize = localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
            savedLanguage = localStorage.getItem(LANGUAGE_STORAGE_KEY);
          }
        } else {
          const entries = await AsyncStorage.multiGet([
            THEME_STORAGE_KEY,
            TEXT_SIZE_STORAGE_KEY,
            LANGUAGE_STORAGE_KEY,
          ]);
          savedScheme = entries[0][1];
          savedTextSize = entries[1][1];
          savedLanguage = entries[2][1];
        }

        if (!active) return;
        setColorScheme(
          savedScheme === 'light' || savedScheme === 'dark'
            ? savedScheme
            : systemScheme === 'dark' ? 'dark' : 'light',
        );
        if (savedTextSize === 'Small' || savedTextSize === 'Standard' || savedTextSize === 'Large') {
          setTextSize(savedTextSize);
        }
        if (savedLanguage === 'English' || savedLanguage === 'Hindi') setLanguage(savedLanguage);
      } catch (error) {
        console.error('Could not load app settings.', error);
        if (active) setColorScheme(systemScheme === 'dark' ? 'dark' : 'light');
      } finally {
        if (active) {
          settingsLoadCompleted.current = true;
          setSettingsLoaded(true);
        }
      }
    }

    void loadSettings();
    return () => {
      active = false;
    };
  }, [systemScheme]);

  useEffect(() => {
    if (!settingsLoaded) return;

    if (Platform.OS !== 'web') Appearance.setColorScheme(colorScheme);
    const preferences: [string, string][] = [
      [THEME_STORAGE_KEY, colorScheme],
      [TEXT_SIZE_STORAGE_KEY, textSize],
      [LANGUAGE_STORAGE_KEY, language],
    ];

    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        try {
          preferences.forEach(([key, value]) => localStorage.setItem(key, value));
        } catch (error) {
          console.error('Could not save app settings.', error);
        }
      }
    } else {
      void AsyncStorage.multiSet(preferences).catch((error: unknown) => {
        console.error('Could not save app settings.', error);
      });
    }
  }, [colorScheme, textSize, language, settingsLoaded]);

  const value = useMemo(
    () => ({ colorScheme, setColorScheme, textSize, setTextSize, language, setLanguage }),
    [colorScheme, textSize, language],
  );
  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

export function useAppTheme() {
  const context = useContext(AppThemeContext);
  if (!context) throw new Error('useAppTheme must be used within AppThemeProvider');
  return context;
}

export function useAppColorScheme() {
  const { colorScheme, textSize } = useAppTheme();
  activeColorScheme = colorScheme;
  activeTextScale = textSize === 'Small' ? 0.9 : textSize === 'Large' ? 1.15 : 1;
  return activeColorScheme;
}

function colorMetrics(color: string) {
  const normalized = color.toLowerCase();
  const named = normalized === 'white' ? '#ffffff' : normalized === 'black' ? '#000000' : normalized;
  const hex = named.startsWith('#') ? named.slice(1) : '';
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(hex)) return null;
  const fullHex = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex;
  const channels = [0, 2, 4].map((index) => parseInt(fullHex.slice(index, index + 2), 16) / 255);
  const maximum = Math.max(...channels);
  const minimum = Math.min(...channels);
  return {
    luminance: 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2],
    saturation: maximum === 0 ? 0 : (maximum - minimum) / maximum,
  };
}

function themedColor(property: string, value: string) {
  const metrics = colorMetrics(value);
  if (metrics === null) return value;
  const { luminance, saturation } = metrics;
  const neutral = saturation < 0.22;

  if (activeColorScheme === 'dark') {
    if (property === 'backgroundColor' && neutral) {
      if (luminance >= 0.88) return '#111214';
      if (luminance >= 0.62) return '#202226';
    }
    if ((property === 'color' || property === 'tintColor') && saturation < 0.72) {
      if (luminance < 0.12) return '#F0F2F5';
      if (luminance < 0.48) return '#C2C7D0';
    }
    if (property.toLowerCase().includes('border') && neutral && luminance > 0.55) return '#35383D';
  } else {
    if (property === 'backgroundColor' && neutral) {
      if (luminance <= 0.12) return '#FFFFFF';
      if (luminance <= 0.34) return '#F2F5F9';
    }
    if ((property === 'color' || property === 'tintColor') && neutral && luminance >= 0.84) return '#17243A';
    if (property.toLowerCase().includes('border') && neutral && luminance < 0.28) return '#E5ECF5';
  }
  return value;
}

export function createThemeAwareStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(
  styles: T,
  options: { preserveWhiteText?: boolean } = {},
): T {
  return new Proxy(styles, {
    get(target, property, receiver) {
      const style = Reflect.get(target, property, receiver);
      if (!style || typeof style !== 'object') return style;

      const adapted: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(style)) {
        if (key === 'fontSize' && typeof value === 'number') {
          adapted[key] = Math.round(value * activeTextScale);
        } else {
          const preserveWhiteText = options.preserveWhiteText &&
            (key === 'color' || key === 'tintColor') &&
            typeof value === 'string' &&
            colorMetrics(value)?.luminance === 1;
          adapted[key] = typeof value === 'string' &&
            !preserveWhiteText &&
            (key === 'color' || key === 'backgroundColor' || key === 'tintColor' || key.toLowerCase().includes('border'))
            ? themedColor(key, value)
            : value;
        }
      }
      return adapted;
    },
  });
}
