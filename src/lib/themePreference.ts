/**
 * Theme preference: 'dark' (default) | 'light' | 'system'.
 * Nothing stored = dark, so new installs match the portal. The stored choice is applied on start.
 * Native: Appearance.setColorScheme. Web: react-native-web ignores setColorScheme and reads the
 * browser media query once, so Appearance.getColorScheme / addChangeListener are answered here.
 */
import { Appearance, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemePreference = 'dark' | 'light' | 'system';
export const THEME_PREF_KEY = 'app.themePreference.v1';

let pref: ThemePreference = 'dark';
const subs = new Set<() => void>();
const webListeners = new Set<(a: { colorScheme: 'dark' | 'light' }) => void>();

const isPref = (v: unknown): v is ThemePreference => v === 'dark' || v === 'light' || v === 'system';

function webSystemScheme(): 'dark' | 'light' {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch { return 'dark'; }
}

function apply(next: ThemePreference) {
  pref = next;
  if (Platform.OS === 'web') {
    const A = Appearance as unknown as {
      getColorScheme: () => 'dark' | 'light' | null;
      addChangeListener: (l: (a: { colorScheme: 'dark' | 'light' }) => void) => { remove: () => void };
    };
    const current = () => (pref === 'system' ? webSystemScheme() : pref);
    A.getColorScheme = current;
    A.addChangeListener = (l) => { webListeners.add(l); return { remove: () => { webListeners.delete(l); } }; };
    webListeners.forEach((l) => l({ colorScheme: current() }));
  } else {
    try { (Appearance.setColorScheme as ((s: unknown) => void) | undefined)?.(next === 'system' ? null : next); } catch { /* keep device scheme */ }
  }
  subs.forEach((s) => s());
}

function watchSystemOnWeb() {
  try {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (pref === 'system') webListeners.forEach((l) => l({ colorScheme: webSystemScheme() }));
    });
  } catch { /* no live system updates on this runtime */ }
}

/** Call once at startup: dark immediately (first paint), then the stored choice. */
export function initThemePreference() {
  apply('dark');
  watchSystemOnWeb();
  AsyncStorage.getItem(THEME_PREF_KEY)
    .then((v) => { if (isPref(v) && v !== pref) apply(v); })
    .catch(() => { /* stay on the dark default */ });
}

export function getThemePreference(): ThemePreference { return pref; }
export function subscribeThemePreference(cb: () => void) { subs.add(cb); return () => { subs.delete(cb); }; }

/** Applies immediately; returns false if it could not be saved (still applied for this session). */
export async function setThemePreference(next: ThemePreference): Promise<boolean> {
  apply(next);
  try { await AsyncStorage.setItem(THEME_PREF_KEY, next); return true; } catch { return false; }
}
