// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, getTheme, isThemeMode, nextTheme, setTheme, THEME_KEY } from './theme';

describe('theme preference', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to system and ignores unknown stored values', () => {
    expect(getTheme()).toBe('system');
    localStorage.setItem(THEME_KEY, 'neon');
    expect(getTheme()).toBe('system');
    expect(isThemeMode('neon')).toBe(false);
  });

  it('persists the chosen mode and applies it to the document', () => {
    setTheme('bright');
    expect(getTheme()).toBe('bright');
    expect(document.documentElement.getAttribute('data-theme')).toBe('bright');

    setTheme('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('removes the override when following the system', () => {
    applyTheme('dark');
    applyTheme('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('cycles bright → dark → system → bright', () => {
    expect(nextTheme('bright')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
    expect(nextTheme('system')).toBe('bright');
  });
});
