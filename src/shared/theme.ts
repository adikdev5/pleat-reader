// The light and dark themes, written as --u-* custom properties on each Pleat Reader surface.
import type { Settings } from './settings';

// One palette for every Pleat Reader surface: reader, page widget and popup.
// Each colour pair keeps at least 4.5:1 contrast for text on its background.
const PALETTES = {
  light: {
    bg: '#F7F5F0',
    surface: '#FFFFFF',
    well: '#F1EEE7',
    ink: '#1E1D1A',
    muted: '#66625A',
    faint: '#CFCAC0',
    line: '#E4E0D7',
    control: '#8F897E',
    'accent-soft': 'rgba(163, 71, 42, .14)',
    accent: '#A3472A',
    'on-accent': '#FFFFFF',
    tint: '#EFE7DD',
    zone: '#EAE2D5',
    mark: '#F4DC9C',
    ring: 'rgba(163, 71, 42, .16)',
    shadow: '0 10px 32px rgba(30, 29, 26, .14)',
  },
  dark: {
    bg: '#141619',
    surface: '#1D2024',
    well: '#17191C',
    ink: '#ECE8E1',
    muted: '#9E9A92',
    faint: '#3D4146',
    line: '#2B2F34',
    control: '#6E737A',
    'accent-soft': 'rgba(232, 145, 111, .18)',
    accent: '#E8916F',
    'on-accent': '#1A120E',
    tint: '#262A30',
    zone: '#23272D',
    mark: '#5B4724',
    ring: 'rgba(232, 145, 111, .2)',
    shadow: '0 16px 48px rgba(0, 0, 0, .5)',
  },
} as const;

export type ThemeName = keyof typeof PALETTES;

const systemDark = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches === true;

/**
 * Light or dark, after resolving Auto (system).
 * Pass `dark` to resolve without matchMedia.
 * @internal Exported for tests.
 */
export function resolveTheme(settings: Pick<Settings, 'theme'>, dark = systemDark()): ThemeName {
  if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
  return dark ? 'dark' : 'light';
}

/** The page outside what you read fades toward charcoal, at the chosen strength. */
export const dimOverlay = (opacity: number) => `rgba(16, 24, 32, ${opacity})`;

/**
 * Writes the palette as --u-* custom properties on an element. Custom properties
 * inherit into shadow roots and survive `all: initial` on a host.
 */
export function applyTheme(element: HTMLElement, settings: Pick<Settings, 'theme'>) {
  const name = resolveTheme(settings);
  for (const [key, value] of Object.entries(PALETTES[name])) element.style.setProperty(`--u-${key}`, value);
  element.style.setProperty('--u-scheme', name);
  element.dataset.pleatTheme = name;
  return name;
}

/** Calls back when the system colour scheme changes; returns a cleanup function. */
export function watchSystemTheme(callback: () => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia('(prefers-color-scheme: dark)');
  if (!query || typeof query.addEventListener !== 'function') return () => {};
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}
