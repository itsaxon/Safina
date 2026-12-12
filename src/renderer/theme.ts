import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ThemeAppearance } from '@shared/types';
import { getPi } from './api';
import { DEFAULT_APPEARANCE, parseAppearance, resolvePalette, type Appearance, type ThemePalette } from './palette';

export type { Appearance, ThemePalette } from './palette';

export type ThemeMode = 'system' | 'dark' | 'light';

const STORAGE_KEY = 'pi-studio:theme';
const APPEARANCE_KEY = 'pi-studio:appearance';

function loadAppearance(): Appearance {
  try {
    return parseAppearance(window.localStorage.getItem(APPEARANCE_KEY));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function applyPalette(mode: ThemeAppearance, appearance: Appearance, palette: ThemePalette) {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.dataset.preset = appearance.preset;
  root.dataset.uiFont = appearance.font;
  for (const [key, value] of Object.entries(palette)) root.style.setProperty(key, value);
}

export function loadThemeMode(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'dark' || raw === 'light' || raw === 'system') return raw;
  } catch {
    /* ignore */
  }
  return 'system';
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

function getSystemAppearance(): ThemeAppearance {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(mode: ThemeMode): ThemeAppearance {
  return mode === 'system' ? getSystemAppearance() : mode;
}

/** Synchronously apply saved theme before React mounts to prevent any startup flash. */
export function applyInitialTheme(): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveTheme(loadThemeMode());
  const appearance = loadAppearance();
  applyPalette(resolved, appearance, resolvePalette(resolved, appearance));
}

export function useTheme(): {
  mode: ThemeMode;
  resolved: ThemeAppearance;
  setMode: (next: ThemeMode) => void;
  appearance: Appearance;
  palette: ThemePalette;
  setAppearance: (next: Appearance) => void;
} {
  const [mode, setModeState] = useState<ThemeMode>(() => loadThemeMode());
  const [system, setSystem] = useState<ThemeAppearance>(() => getSystemAppearance());
  const [appearance, setAppearanceState] = useState(loadAppearance);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystem(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const resolved: ThemeAppearance = mode === 'system' ? system : mode;
  const palette = useMemo(() => resolvePalette(resolved, appearance), [resolved, appearance]);

  useLayoutEffect(() => {
    applyPalette(resolved, appearance, palette);
  }, [resolved, appearance, palette]);

  useEffect(() => {
    void getPi().setTitlebarTheme?.(resolved, palette['--bg-main'], palette['--text-2']);
  }, [resolved, palette]);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    saveThemeMode(next);
  };

  const setAppearance = (next: Appearance) => {
    setAppearanceState(next);
    try {
      window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
    } catch {
      // Settings remain active for this window when browser storage is disabled.
    }
  };

  return { mode, resolved, setMode, appearance, palette, setAppearance };
}
