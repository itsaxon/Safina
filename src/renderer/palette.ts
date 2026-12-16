import type { ThemeAppearance } from '@shared/types';

// A preset defines both appearances. Only the three editable colors are stored.
interface Colors {
  background: string;
  foreground: string;
  accent: string;
}

function colors(background: string, foreground: string, accent: string): Colors {
  return { background, foreground, accent };
}

export const PRESETS = {
  safina: {
    zh: 'Safina', en: 'Safina',
    light: colors('#ffffff', '#15151a', '#245cd5'),
    dark: colors('#181818', '#ececec', '#90b7ff'),
  },
  graphite: {
    zh: '石墨', en: 'Graphite',
    light: colors('#fafafa', '#181818', '#282828'),
    dark: colors('#171717', '#f5f5f5', '#f0f0f0'),
  },
  ocean: {
    zh: '深海', en: 'Ocean',
    light: colors('#f3f9fe', '#14293e', '#006c9a'),
    dark: colors('#0e1c29', '#e2f1ff', '#6bd3ff'),
  },
  grove: {
    zh: '松林', en: 'Grove',
    light: colors('#f4faf6', '#142c25', '#087458'),
    dark: colors('#121f1c', '#e1f1e8', '#77d8b2'),
  },
  iris: {
    zh: '鸢尾', en: 'Iris',
    light: colors('#f8f7ff', '#2b2442', '#6743c5'),
    dark: colors('#1c1828', '#eeebff', '#bca7ff'),
  },
  rose: {
    zh: '玫瑰', en: 'Rose',
    light: colors('#fff7f9', '#351f28', '#b22e60'),
    dark: colors('#24181f', '#ffebf1', '#ff9fbd'),
  },
  sand: {
    zh: '暖砂', en: 'Sand',
    light: colors('#fcf8f0', '#35291b', '#9a4909'),
    dark: colors('#231e19', '#f7efe4', '#f7b573'),
  },
} as const;

export type PresetId = keyof typeof PRESETS;
export type ColorKey = keyof Colors;
export type Appearance = {
  preset: PresetId;
  font: 'inter' | 'system' | 'serif';
  light?: Partial<Colors>;
  dark?: Partial<Colors>;
};
export const DEFAULT_APPEARANCE: Appearance = { preset: 'safina', font: 'inter' };

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function parseAppearance(raw: string | null): Appearance {
  if (!raw) return DEFAULT_APPEARANCE;
  try {
    const data = JSON.parse(raw);
    if (!data || !Object.hasOwn(PRESETS, data.preset) || typeof data.preset !== 'string') return DEFAULT_APPEARANCE;
    const appearance: Appearance = {
      preset: data.preset,
      font: data.font === 'serif' || data.font === 'system' ? data.font : 'inter',
    };
    for (const mode of ['dark', 'light'] as const) {
      const overrides: Partial<Colors> = {};
      for (const key of ['background', 'foreground', 'accent'] as const) {
        const value = data[mode]?.[key];
        if (isHex(value)) overrides[key] = value;
      }
      if (Object.keys(overrides).length && validColors(mode, { ...PRESETS[appearance.preset][mode], ...overrides })) {
        appearance[mode] = overrides;
      }
    }
    return appearance;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function themeColors(mode: ThemeAppearance, appearance: Appearance): Colors {
  return { ...PRESETS[appearance.preset][mode], ...appearance[mode] };
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function mix(from: string, to: string, amount: number): string {
  const end = channels(to);
  return '#' + channels(from).map((v, i) =>
    Math.round(v + (end[i] - v) * amount).toString(16).padStart(2, '0')
  ).join('');
}

function luminance(color: string): number {
  const [r, g, b] = channels(color).map((value) => {
    const n = value / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Keep the OS titlebar symbols and the text on raised surfaces legible.
export function validColors(mode: ThemeAppearance, colors: Colors): boolean {
  const level = luminance(colors.background);
  return (mode === 'light' ? level >= 0.55 : level <= 0.08)
    && contrastRatio(colors.background, colors.foreground) >= 6;
}

function readable(color: string, surface: string, target: string, ratio: number): string {
  if (contrastRatio(color, surface) >= ratio) return color;
  for (let i = 1; i < 20; i++) {
    const next = mix(color, target, i / 20);
    if (contrastRatio(next, surface) >= ratio) return next;
  }
  return target;
}

export function resolvePalette(mode: ThemeAppearance, appearance: Appearance) {
  const { background: bg, foreground: fg, accent } = themeColors(mode, appearance);
  const dark = mode === 'dark';
  const surface = mix(bg, fg, dark ? 0.045 : 0.025);
  const elevated = dark ? surface : mix(bg, '#ffffff', 0.6);
  const bubble = mix(bg, fg, dark ? 0.07 : 0.05);
  const button = readable(accent, bubble, fg, 3);
  const ink = contrastRatio(button, '#ffffff') >= 4.5 ? '#ffffff' : '#000000';
  const hover = mix(button, ink === '#ffffff' ? '#000000' : '#ffffff', 0.1);
  const muted = (ratio: number) => readable(mix(bg, fg, ratio), bubble, fg, 4.5);
  return {
    '--bg-main': bg,
    '--bg-side': dark ? mix(bg, '#000000', 0.08) : surface,
    '--bg-elev': elevated,
    '--bg-elev-2': bubble,
    '--bg-bubble': bubble,
    '--bg-code': dark ? mix(bg, '#000000', 0.15) : mix(bg, fg, 0.035),
    '--text-1': fg,
    '--text-2': muted(0.92),
    '--text-3': muted(0.74),
    '--text-4': muted(0.68),
    '--cta-bg': button,
    '--cta-bg-hover': hover,
    '--cta-ink': ink,
    '--accent-cta': button,
    '--accent-cta-hover': hover,
    '--run': readable(accent, bubble, fg, 4.5),
  };
}

export type ThemePalette = ReturnType<typeof resolvePalette>;
