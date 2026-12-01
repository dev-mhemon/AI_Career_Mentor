'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  applyThemeToDocument,
  DEFAULT_THEME,
  readClientTheme,
  resolveTheme,
  type Theme,
} from './config';

export interface ThemeContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  /** Initial SSR-resolved theme (`'light'` default, `'dark'` secondary). */
  initialTheme?: Theme;
  children: ReactNode;
}

/**
 * Client-side two-state Light / Dark theme provider hydrated from the server-read `acm_theme` cookie.
 *
 * When `setTheme(next)` is called:
 * 1. Persists `acm_theme` cookie (`path=/; max-age=31536000; SameSite=Lax`).
 * 2. Toggles `.dark` and sets `data-theme` on `document.documentElement` synchronously.
 * 3. Updates React state synchronously (compatible with `flushSync` inside `document.startViewTransition`).
 */
export function ThemeProvider({
  initialTheme = DEFAULT_THEME,
  children,
}: ThemeProviderProps) {
  const safeInitial = resolveTheme(initialTheme);
  const [theme, setThemeState] = useState<Theme>(safeInitial);
  const [prevInitialTheme, setPrevInitialTheme] = useState<Theme>(safeInitial);
  const themeRef = useRef<Theme>(theme);

  if (safeInitial !== prevInitialTheme) {
    setPrevInitialTheme(safeInitial);
    setThemeState(safeInitial);
  }

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.toggle('dark', theme === 'dark');
      root.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const setTheme = useCallback((nextRaw: Theme) => {
    const next = resolveTheme(nextRaw);
    themeRef.current = next;
    applyThemeToDocument(next);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: Theme = themeRef.current === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }, [setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
    }),
    [theme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

/**
 * Hook returning `{ theme, setTheme, toggleTheme }`.
 * Works both inside `<ThemeProvider>` and in standalone unit tests (falling back to `readClientTheme()`).
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const [, setFallbackTick] = useState(0);
  const fallbackTheme = readClientTheme();

  const setFallbackTheme = useCallback((nextRaw: Theme) => {
    const next = resolveTheme(nextRaw);
    applyThemeToDocument(next);
    setFallbackTick((tick) => tick + 1);
  }, []);

  const toggleFallbackTheme = useCallback(() => {
    const current = readClientTheme();
    setFallbackTheme(current === 'dark' ? 'light' : 'dark');
  }, [setFallbackTheme]);

  const fallbackValue = useMemo<ThemeContextValue>(
    () => ({
      theme: fallbackTheme,
      setTheme: setFallbackTheme,
      toggleTheme: toggleFallbackTheme,
    }),
    [fallbackTheme, setFallbackTheme, toggleFallbackTheme],
  );

  return ctx ?? fallbackValue;
}
