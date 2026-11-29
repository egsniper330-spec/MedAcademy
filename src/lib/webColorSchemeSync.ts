/**
 * WEB ONLY: make "follow the device light/dark setting" update screens that are
 * already open.
 *
 * react-native-web's Appearance registers one matchMedia listener per
 * useColorScheme() call, and every render removes and re-adds it. When the
 * browser/OS scheme changes, those add/remove calls happen while the browser is
 * still delivering the change event, so some mounted screens never receive it
 * and keep the old colors until they remount.
 *
 * This keeps ONE matchMedia listener and notifies a snapshot of subscribers,
 * so add/remove during delivery cannot skip anyone. It reads the device scheme
 * only: no setting, no stored preference, no forced scheme. Native is untouched.
 */
import { Appearance, Platform } from 'react-native';

type Listener = (p: { colorScheme: 'light' | 'dark' }) => void;

let installed = false;

export function installWebColorSchemeSync() {
  if (installed || Platform.OS !== 'web' || typeof window === 'undefined' || !window.matchMedia) return;
  installed = true;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const subs = new Set<Listener>();
  mq.addEventListener?.('change', () => {
    const colorScheme = mq.matches ? 'dark' : 'light';
    Array.from(subs).forEach((l) => l({ colorScheme }));
  });
  (Appearance as unknown as { addChangeListener: (l: Listener) => { remove: () => void } })
    .addChangeListener = (listener: Listener) => {
      subs.add(listener);
      return { remove: () => { subs.delete(listener); } };
    };
}

installWebColorSchemeSync();
