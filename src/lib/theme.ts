import { useEffect, useSyncExternalStore } from 'react';

/** Default is "snow" (winter palette + falling snowflakes); "system" follows the device's light/dark setting. Stored per device only. */
export type ThemePref = 'system' | 'light' | 'dark' | 'snow';

type BaseThemePref = Exclude<ThemePref, 'snow'>;

// Versioned key (v2) resets pre-Snow Light/Dark overrides once so everyone lands on Snow by default.
const KEY = 'theme.v2';
const PREV_KEY = 'theme.v2.prev';
const DEFAULT_THEME: ThemePref = 'snow';

// Browser/status-bar color per theme (matches the header).
const BAR: Record<'light' | 'dark' | 'snow', string> = {
  light: '#f4f0e6',
  dark: '#0a1310',
  snow: '#f2f6fc',
};

const listeners = new Set<() => void>();
let fallbackPref: ThemePref = DEFAULT_THEME;
let fallbackPrev: BaseThemePref = 'system';
let storageUnavailable = false;

function notify() {
  for (const fn of listeners) fn();
}

export function parseThemePref(value: string | null): ThemePref {
  return value === 'system' || value === 'light' || value === 'dark' || value === 'snow' ? value : DEFAULT_THEME;
}

function parseBaseThemePref(value: string | null): BaseThemePref {
  return value === 'light' || value === 'dark' ? value : 'system';
}

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function themeColorFor(pref: ThemePref, systemDark: boolean): string {
  if (pref === 'snow') return BAR.snow;
  if (pref === 'dark') return BAR.dark;
  if (pref === 'light') return BAR.light;
  return systemDark ? BAR.dark : BAR.light;
}

export function getThemePref(): ThemePref {
  if (storageUnavailable) return fallbackPref;
  try {
    return parseThemePref(localStorage.getItem(KEY));
  } catch {
    return fallbackPref;
  }
}

function getPrevThemePref(): BaseThemePref {
  if (storageUnavailable) return fallbackPrev;
  try {
    return parseBaseThemePref(localStorage.getItem(PREV_KEY));
  } catch {
    return fallbackPrev;
  }
}

export function applyThemePref(pref: ThemePref) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (pref === 'system') delete root.dataset.theme;
  else root.dataset.theme = pref;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColorFor(pref, systemPrefersDark()));
}

export function setThemePref(next: ThemePref) {
  const current = getThemePref();
  fallbackPref = next;
  if (next === 'snow' && current !== 'snow') {
    fallbackPrev = current;
  } else if (next !== 'snow') {
    fallbackPrev = next;
  }

  try {
    if (next === 'snow') {
      if (current !== 'snow') {
        if (current === 'system') localStorage.removeItem(PREV_KEY);
        else localStorage.setItem(PREV_KEY, current);
      }
      localStorage.setItem(KEY, 'snow');
    } else {
      localStorage.removeItem(PREV_KEY);
      localStorage.setItem(KEY, next);
    }
    storageUnavailable = false;
  } catch {
    // Storage unavailable (private mode): the choice still applies until the page is closed.
    storageUnavailable = true;
  }

  applyThemePref(next);
  notify();
}

/** Toggle Snow theme on or off, returning to whichever non-snow theme was active before (or device default). */
export function toggleSnowTheme() {
  const current = getThemePref();
  if (current === 'snow') {
    setThemePref(getPrevThemePref());
  } else {
    setThemePref('snow');
  }
}

export function subscribeThemePref(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) {
      applyThemePref(getThemePref());
      notify();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

export function useThemePref(): [ThemePref, (pref: ThemePref) => void] {
  const pref = useSyncExternalStore<ThemePref>(subscribeThemePref, getThemePref, () => DEFAULT_THEME);

  useEffect(() => {
    applyThemePref(pref);
    if (pref !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => applyThemePref('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [pref]);

  return [pref, setThemePref];
}
