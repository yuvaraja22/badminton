import { afterEach, describe, expect, it, vi } from 'vitest';
import { getThemePref, parseThemePref, setThemePref, subscribeThemePref, themeColorFor, toggleSnowTheme } from './theme';

function mockLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

describe('theme preferences', () => {
  afterEach(() => {
    mockLocalStorage();
    setThemePref('snow');
    vi.unstubAllGlobals();
  });

  it('parses known theme preferences and defaults to snow', () => {
    expect(parseThemePref('system')).toBe('system');
    expect(parseThemePref('light')).toBe('light');
    expect(parseThemePref('dark')).toBe('dark');
    expect(parseThemePref('snow')).toBe('snow');
    expect(parseThemePref(null)).toBe('snow');
    expect(parseThemePref('unknown')).toBe('snow');
  });

  it('picks the matching status-bar color for each theme', () => {
    expect(themeColorFor('light', false)).toBe('#f4f0e6');
    expect(themeColorFor('light', true)).toBe('#f4f0e6');
    expect(themeColorFor('dark', false)).toBe('#0a1310');
    expect(themeColorFor('dark', true)).toBe('#0a1310');
    expect(themeColorFor('snow', false)).toBe('#f2f6fc');
    expect(themeColorFor('snow', true)).toBe('#f2f6fc');
    expect(themeColorFor('system', false)).toBe('#f4f0e6');
    expect(themeColorFor('system', true)).toBe('#0a1310');
  });

  it('defaults to snow on a fresh device (and resets legacy overrides once) while persisting new selections', () => {
    const store = mockLocalStorage();

    // Legacy Light/Dark overrides stored under the old 'theme' key are ignored so everyone lands on Snow once.
    store.set('theme', 'dark');
    expect(getThemePref()).toBe('snow');

    // Fresh device defaults to snow; toggling off switches to system (saved explicitly) and toggling back restores snow.
    toggleSnowTheme();
    expect(getThemePref()).toBe('system');
    expect(store.get('theme.v2')).toBe('system');
    toggleSnowTheme();
    expect(getThemePref()).toBe('snow');
    expect(store.get('theme.v2')).toBe('snow');

    // Starting from dark -> toggle on -> toggle off returns to dark.
    setThemePref('dark');
    toggleSnowTheme();
    expect(getThemePref()).toBe('snow');
    expect(store.get('theme.v2.prev')).toBe('dark');
    toggleSnowTheme();
    expect(getThemePref()).toBe('dark');
    expect(store.has('theme.v2.prev')).toBe(false);

    // Starting from light -> setThemePref('snow') -> toggleSnowTheme returns to light.
    setThemePref('light');
    setThemePref('snow');
    expect(getThemePref()).toBe('snow');
    toggleSnowTheme();
    expect(getThemePref()).toBe('light');

    // Picking a non-snow theme directly clears the remembered previous theme.
    setThemePref('dark');
    setThemePref('snow');
    setThemePref('light');
    expect(getThemePref()).toBe('light');
    expect(store.has('theme.v2.prev')).toBe(false);
  });

  it('notifies subscribers when theme changes', () => {
    mockLocalStorage();
    const calls: string[] = [];
    const unsubscribe = subscribeThemePref(() => calls.push(getThemePref()));

    toggleSnowTheme();
    toggleSnowTheme();
    unsubscribe();
    setThemePref('dark');

    expect(calls).toEqual(['system', 'snow']);
  });

  it('keeps working in memory when storage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });

    setThemePref('dark');
    expect(getThemePref()).toBe('dark');
    toggleSnowTheme();
    expect(getThemePref()).toBe('snow');
    toggleSnowTheme();
    expect(getThemePref()).toBe('dark');
  });
});
