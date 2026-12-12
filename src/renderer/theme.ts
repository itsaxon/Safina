import { useEffect, useState } from 'react';
import type { ThemeAppearance } from '@shared/types';
import { getPi } from './api';

export type ThemeMode = 'system' | 'dark' | 'light';

const STORAGE_KEY = 'pi-studio:theme';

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
  document.documentElement.dataset.theme = resolved;
}

export function useTheme(): {
  mode: ThemeMode;
  resolved: ThemeAppearance;
  setMode: (next: ThemeMode) => void;
} {
  const [mode, setModeState] = useState<ThemeMode>(() => loadThemeMode());
  const [system, setSystem] = useState<ThemeAppearance>(() => getSystemAppearance());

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

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    void getPi().setTitlebarTheme?.(resolved);
  }, [resolved]);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    saveThemeMode(next);
  };

  return { mode, resolved, setMode };
}
