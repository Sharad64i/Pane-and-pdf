// Theme preference: "bright" forces the light palette, "dark" forces the dark
// palette and "system" follows the OS. The choice lives in localStorage so the
// inline bootstrap script in index.html can apply it before the first paint.
export type ThemeMode = 'bright' | 'dark' | 'system';

export const THEME_KEY = 'pane-and-pdf:theme';
const MODES: readonly ThemeMode[] = ['bright', 'dark', 'system'];
const CYCLE: Record<ThemeMode, ThemeMode> = { bright: 'dark', dark: 'system', system: 'bright' };

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

export function getTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    return isThemeMode(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

/** Apply a mode to the document; "system" removes the override. */
export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
}

export function setTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Private mode may block storage; the choice still works this session.
  }
  applyTheme(mode);
}

/** Bright → Dark → System → Bright… */
export function nextTheme(mode: ThemeMode): ThemeMode {
  return CYCLE[mode];
}
