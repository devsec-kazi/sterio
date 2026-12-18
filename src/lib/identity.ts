/**
 * Client session, device fingerprint, and multi-theme state helpers.
 */

const DEVICE_ID_KEY = 'stereo_device_id';
const TAB_ID_KEY = 'stereo_tab_id';
const THEME_MODE_KEY = 'stereo_theme_mode';
const COLOR_THEME_KEY = 'stereo_color_theme';

function randomToken(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const next = randomToken('dev');
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return randomToken('dev');
  }
}

export function getTabId(): string {
  try {
    const existing = sessionStorage.getItem(TAB_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const next = randomToken('tab');
    sessionStorage.setItem(TAB_ID_KEY, next);
    return next;
  } catch {
    return randomToken('tab');
  }
}

export type ThemeMode = 'dark' | 'light';
export type ColorTheme = 'midnight' | 'ocean' | 'sunset' | 'forest';

export const COLOR_THEMES: Array<{
  id: ColorTheme;
  label: string;
  swatch: string;
}> = [
  { id: 'midnight', label: 'Midnight', swatch: '#6366F1' },
  { id: 'ocean', label: 'Ocean', swatch: '#0EA5E9' },
  { id: 'sunset', label: 'Sunset', swatch: '#F43F5E' },
  { id: 'forest', label: 'Forest', swatch: '#10B981' },
];

export function hasSavedThemeMode(): boolean {
  try {
    const saved = localStorage.getItem(THEME_MODE_KEY);
    return saved === 'light' || saved === 'dark';
  } catch {
    return false;
  }
}

export function getInitialThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_MODE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

export function getInitialColorTheme(): ColorTheme {
  try {
    const saved = localStorage.getItem(COLOR_THEME_KEY);
    if (saved === 'midnight' || saved === 'ocean' || saved === 'sunset' || saved === 'forest') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'midnight';
}

export function applyTheme(mode: ThemeMode, colorTheme: ColorTheme, persistMode = true): void {
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-theme', colorTheme);

  try {
    if (persistMode) {
      localStorage.setItem(THEME_MODE_KEY, mode);
    }
    localStorage.setItem(COLOR_THEME_KEY, colorTheme);
  } catch {
    // ignore
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const darkBgMap: Record<ColorTheme, string> = {
      midnight: '#0B0E14',
      ocean: '#07111D',
      sunset: '#140C10',
      forest: '#08120E',
    };
    const lightBgMap: Record<ColorTheme, string> = {
      midnight: '#F6F7FB',
      ocean: '#F4F8FC',
      sunset: '#FCF6F5',
      forest: '#F4FAF6',
    };
    metaTheme.setAttribute('content', mode === 'dark' ? darkBgMap[colorTheme] : lightBgMap[colorTheme]);
  }
}
