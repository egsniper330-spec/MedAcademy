// Project guard — MUST be the very first import.
// Installs the global fetch interceptor that hard-blocks any request to the
// retired backend (itrcmypbgqyaseexwvks).  Any forgotten dependency
// will throw immediately with a full diagnostic instead of silently succeeding.
import { assertBackendConfigured } from '@/lib/backend-config-guard';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Stack } from 'expo-router';
import { View, AppState, Platform, useColorScheme } from 'react-native';
import { PortalHost } from '@rn-primitives/portal';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as NavigationBar from 'expo-navigation-bar';
import { useSystemBars } from '@/lib/useSystemBars';
// DEV-ONLY startup timing (see lib/perfTimeline). No product behaviour and no
// cost in production: every entry point is a no-op outside a dev build.
import { markPerf } from '@/lib/perfTimeline';

// First observable stage: the root layout module has been evaluated.
markPerf('js-start');
// expo-screen-capture: import the JS module directly so we call the real
// preventScreenCaptureAsync / allowScreenCaptureAsync wrapper functions.
//
// WHY NOT requireOptionalNativeModule:
//   requireOptionalNativeModule('ExpoScreenCapture') returns the RAW native
//   module proxy, which only exposes the low-level native methods:
//     .preventScreenCapture()  (no key, no async wrapper)
//     .allowScreenCapture()    (no key, no async wrapper)
//   The public API functions preventScreenCaptureAsync(key) and
//   allowScreenCaptureAsync(key) live in the JS wrapper (ScreenCapture.js),
//   NOT on the native proxy.  Calling .preventScreenCaptureAsync() on the
//   proxy returns undefined → TypeError: undefined is not a function → CRASH.
//
// SAFE IMPORT: expo-screen-capture/build/ScreenCapture.js itself guards every
// call with `if (!ExpoScreenCapture.preventScreenCapture)` before invoking the
// native method, so it is safe even on platforms where the native module is
// not linked (the function throws UnavailabilityError, which we .catch()).
// On web, we guard with process.env.EXPO_OS === 'web' before calling anything.
import * as ScreenCaptureLib from '@/lib/screenCaptureGuard';

import { SessionProvider, useSession } from '@/ctx';
import { I18nProvider } from '@/lib/i18n';
import { ToastProvider } from '@/components/Toast';
import { ImpersonationBanner } from '@/components/ImpersonationBanner';
import { rearmImpersonationAfterReload } from '@/lib/impersonationService';
import { SecurityProvider, useSecurity } from '@/lib/SecurityContext';
import { SecureAppOverlay } from '@/components/SecureAppOverlay';
import ForceUpdateScreen from '@/components/ForceUpdateScreen';
import { useUpdate } from '@/lib/useForceUpdate';
import { initUpdateLifecycle } from '@/lib/updateConfigService';
import { initOfflineTransitions } from '@/lib/offlineTransition';
import { initAccountRefreshLifecycle } from '@/lib/accountRefresh';
import { MaintenanceGate } from '@/components/MaintenanceGate';
import { reevaluateMaintenanceAfterAuth } from '@/lib/maintenanceService';
import { wireMaintenanceLifecycle } from '@/lib/maintenanceService';
import "../global.css";

// Fail clearly when the authoritative PHP API is not configured.
assertBackendConfigured();

/**
 * ForceUpdateGate — mounted at the ROOT level, above ALL navigation, but the
 * HARD BLOCK now applies to the PROTECTED surface only.
 *
 * Execution order guarantees:
 *   ForceUpdateGate > authentication > home > course loading > video playback
 *
 * Authoritative state comes from updateConfigService (versionCode comparison
 * + server-side HTTP 426 interception). This UI is NOT the security boundary —
 * the backend rejects unsupported versions on every protected call.
 *
 * STARTUP CONTRACT (both reported defects fixed):
 *   The version check is a BACKGROUND request and is never a render
 *   dependency.
 *     • no session (splash, sign-in, auth screens) → never blocked here; the
 *       (auth) layout's UpdateAuthGate enforces a confirmed requirement at the
 *       authentication checkpoint;
 *     • session present (the authenticated shell) → rendered immediately. Only
 *       a CONFIRMED mandatory update (`gateBlocks`, i.e. verdict
 *       UPDATE_REQUIRED) replaces it with the full-screen update page.
 *
 *   There is deliberately NO "Checking for updates…" wall: an unresolved
 *   verdict ('pending') — a check in flight OR a failed/unreachable endpoint —
 *   used to hard-block the whole shell, which is exactly the blocking startup
 *   screen this change removes. A failure is never treated as "no update
 *   needed" either: enforcement stays with the confirmed verdict, the next
 *   checkpoint's retry, and the server's 426 rejection of every protected
 *   request.
 *
 * Re-checks on every foreground return; a block never auto-clears — only an
 * explicit successful evaluation can clear it.
 */
function ForceUpdateGate({ children }: { children: React.ReactNode }) {
  const update = useUpdate();
  // The surface decides whether the update state may hard-block this render:
  // with no session there is nothing protected to withhold (the root Stack's
  // Protected guard keeps (app) out of the route table until a session exists).
  const { session } = useSession();
  const protectedSurface = !!session;

  // Wire the remote-check lifecycle exactly once (cold start + foreground),
  // plus the online⇄offline transition service (update-policy refresh,
  // security-policy invalidation and download reconciliation on reconnect).
  useEffect(() => {
    const un1 = initUpdateLifecycle();
    const un2 = initOfflineTransitions();
    const un3 = initAccountRefreshLifecycle(); // foreground + reconnect triggers
    const un4 = wireMaintenanceLifecycle();    // cold start + foreground probe of /maintenance
    return () => { un1(); un2(); un3(); un4(); };
  }, []);

  // ── Confirmed mandatory update → full-screen block (protected surface) ─────
  // UPDATE_REQUIRED always blocks a signed-in session (mode OPTIONAL/FORCED is
  // deliberately not consulted — the shipped semantics, preserved). An
  // UNRESOLVED verdict does NOT block: the check is a background request, and
  // hiding the shell behind a spinner is the defect this gate no longer has.
  // `gateBlocks` is derived from the SAME pure decision as the (app) shell gate
  // (securityStateModel.resolveUpdateGateDecision + updateGateBlocks, both
  // unit-tested), so the two gates can never disagree.
  const hardBlocked = protectedSurface && update.gateBlocks;

  if (hardBlocked) {
    return <ForceUpdateScreen />;
  }

  // ── Normal + optional soft banner ─────────────────────────────────────────
  const softAvailable = update.verdict === 'UPDATE_REQUIRED' && update.mode === 'OPTIONAL';
  return (
    <View style={{ flex: 1 }}>
      {children}
      {softAvailable && (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0 }}>
          <ForceUpdateScreen />
        </View>
      )}
    </View>
  );
}

/**
 * RootScreenCapture — iOS screenshot/screen-recording protection at the ROOT level.
 *
 * Security guarantee: protection covers all auth screens and the entire session, from
 * the moment the session state is known (isLoading=false) until the app is closed.
 *
 * WHY we wait for isLoading=false before activating:
 * ────────────────────────────────────────────────────────────────────────────────
 * expo-screen-capture's iOS native module (ExpoScreenCapture / ScreenCaptureModule)
 * implements preventScreenCapture() using the UITextField secure-layer trick:
 *
 *   func preventScreenshots() {
 *     let textField = UITextField()
 *     textField.isSecureTextEntry = true
 *     // On iOS 17+, UITextField allocates private CALayer sublayers immediately
 *     // on creation, even before being added to any view hierarchy.
 *     if let sublayer = textField.layer.sublayers?.first {
 *       keyWindow.layer.removeFromSuperlayer()       // ← detaches window from screen
 *       sublayer.addSublayer(keyWindow.layer)        // ← moves into private off-screen layer
 *     }
 *   }
 *
 * On iOS with New Architecture (Fabric/JSI), useEffects fire synchronously with
 * the first JS→native commit, which is dispatched to the main thread in the SAME
 * run-loop cycle as the initial CATransaction.flush(). At that point the window's
 * CALayer tree has been constructed in memory but the layers have NOT yet been
 * presented to the iOS display compositor (the GPU has not received the first frame).
 *
 * When preventScreenCapture() runs at this moment:
 *   1. keyWindow.layer.removeFromSuperlayer() — detaches the window layer from the
 *      screen's root layer before the compositor has registered it.
 *   2. sublayer.addSublayer(keyWindow.layer) — reparents it into UITextField's
 *      private off-screen CALayer (backed by no UIWindow or UIScreen).
 *
 * Result: the entire app renders into an off-screen buffer. The physical display
 * receives no content. The screen appears completely BLACK.
 *
 * Fix: gate preventScreenCapture on isLoading=false. By that point:
 *   • SessionProvider.getSession() has completed (one async round-trip).
 *   • At least one React render cycle and main-thread run-loop iteration have passed.
 *   • The CATransaction for the first frame has been flushed and presented.
 *   • The window's CALayer is fully registered with the display compositor.
 *   • Reparenting now works correctly — content remains visible.
 *
 * Security: the loading phase shows only an ActivityIndicator (no sensitive content).
 * Protection activates before any auth screen or user-owned content is ever rendered.
 *
 * Key = 'root-shell' — distinct from the (app)/ 'app-shell' key and the lesson 'lesson'
 * key. All three locks must be individually released before the OS permits capture again.
 *
 * Super Admin bypass: when a verified Super Admin session is active, we release this
 * root-level lock so they can take screenshots in their administrative capacity.
 *
 * AppState: protection is re-applied on every foreground transition to survive
 * background/foreground cycles where iOS may reset the UITextField secure state.
 */
const ROOT_SC_KEY = 'root-shell';

/**
 * useFirstFramePresented — true only once the UI thread has committed AND
 * presented at least one real frame.
 *
 * Two requestAnimationFrame ticks (the double-rAF convention already used by
 * useFullscreenWatermark / watermarkInjection) guarantee the first commit has
 * been flushed by the UI thread; the trailing setTimeout(0) then defers past
 * the CATransaction that presents it.
 *
 * WHY THIS EXISTS — the launch black screen:
 * `isLoading` alone is NOT sufficient evidence that a frame has been presented.
 * `isLoading` is flipped by getSession() (a LOCAL SecureStore read, a few ms) and
 * the timing of the first real content is not bounded by it — and once a session
 * exists the protected update wall (a NETWORK call to /app/version, hundreds of
 * ms later) can still replace the tree while the first frames are being
 * presented. Either way `isLoading` can flip while frames are still presenting,
 * and the un-deferred preventScreenCaptureAsync() below would call
 * keyWindow.layer.removeFromSuperlayer() + reparent into the secure UITextField
 * sublayer in that same run-loop iteration: the app renders into an off-screen
 * buffer, the display receives nothing, and the screen stays BLACK even though
 * JS keeps running (the wall then unmounts, the shell mounts — into a detached
 * window). Deferring until a frame is actually presented is what the sibling
 * call sites in this file and in (app)/_layout.tsx already do.
 */
function useFirstFramePresented(): boolean {
  const [presented, setPresented] = useState(false);
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') {
      setPresented(true);
      return;
    }
    let raf2 = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        timer = setTimeout(() => setPresented(true), 0);
      });
    });
    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  return presented;
}

function RootScreenCapture() {
  const { isSuperAdmin } = useSecurity();
  const isSuperAdminRef = useRef(isSuperAdmin);
  isSuperAdminRef.current = isSuperAdmin;

  // isLoading from SessionProvider: false once getSession() has resolved.
  // We MUST NOT call preventScreenCaptureAsync until isLoading=false.
  // See detailed explanation in the comment block above.
  const { isLoading } = useSession();

  // A frame must have been PRESENTED before we reparent the window layer
  // (see useFirstFramePresented — the launch-timing half of this contract).
  const framePresented = useFirstFramePresented();

  // Apply / release based on Super Admin status.
  // Gated on !isLoading AND a presented first frame, and the native call itself
  // is deferred to the next run-loop iteration (setTimeout(0)) — exactly like
  // the AppState re-apply path below — so the reparent can never land in the
  // same iteration as the CATransaction that presents the frame.
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    if (isLoading || !framePresented) {
      return;
    }
    const timer = setTimeout(() => {
      if (isSuperAdmin) {
        // Super Admin: release the root-level lock so they can screenshot freely
        ScreenCaptureLib.allowScreenCaptureAsync(ROOT_SC_KEY)
          .catch(() => {});
      } else {
        // Normal user (including unauthenticated): protection must be active
        ScreenCaptureLib.preventScreenCaptureAsync(ROOT_SC_KEY)
          .catch(() => {});
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [isSuperAdmin, isLoading, framePresented]);

  // Re-apply on every foreground transition — iOS may reset the protection state
  // across background/foreground cycles (particularly on older iOS versions).
  //
  // iOS TIMING FIX — setTimeout(0) in AppState 'active' handler:
  // When iOS resumes from background it re-presents the window on the display
  // compositor. On iOS New Architecture (Fabric/JSI) the AppState 'active' event
  // fires on the same main-thread run-loop iteration as the incoming CATransaction
  // that re-presents the first resumed frame. If preventScreenCapture() runs in
  // that same iteration, it calls keyWindow.layer.removeFromSuperlayer() before
  // the resumed frame has been flushed to the compositor → BLACK SCREEN (identical
  // mechanism to the startup race in the isLoading effect above).
  //
  // A single setTimeout(0) defers the call to the NEXT run-loop iteration, by
  // which point the resume CATransaction has already flushed. The window layer
  // is re-registered with the compositor before we reparent it.
  //
  // Android: FLAG_SECURE never reparents the window layer; this timing is harmless.
  // Web: guarded by the EXPO_OS check.
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (isSuperAdminRef.current) {
            ScreenCaptureLib.allowScreenCaptureAsync(ROOT_SC_KEY).catch(() => {});
          } else {
            ScreenCaptureLib.preventScreenCaptureAsync(ROOT_SC_KEY).catch(() => {});
          }
        }, 0);
      }
    });
    return () => {
      if (timer !== null) clearTimeout(timer);
      sub.remove();
    };
  }, []);

  // Release the root-level lock on unmount (clean state for web/test environments).
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    return () => {
      ScreenCaptureLib.allowScreenCaptureAsync(ROOT_SC_KEY).catch(() => {});
    };
  }, []);

  return null;
}

function RootLayoutNav() {
  const { session, isLoading } = useSession();

  // CRITICAL: <Stack> MUST always be rendered — returning early (spinner) before
  // the navigator mounts leaves expo-router with an empty route table.
  // When the app opens via deep link (medacademy:///) the path "/" arrives before
  // isLoading settles, causing "Unmatched Route" if Stack isn't mounted yet.
  //
  // Fix: always render Stack. The root index.tsx handles the loading/redirect logic.
  // Stack.Protected with guard=false simply removes routes from the active table;
  // expo-router then falls back to the nearest registered sibling ("index").
  // index is registered OUTSIDE Protected so it is always available as the fallback.
  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* index is ALWAYS in the route table — serves as loading screen and landing page */}
      <Stack.Screen name="index" />
      {/* Public routes (sign-in, sign-up, etc.) — active only when not logged in */}
      <Stack.Protected guard={!session && !isLoading}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Protected routes — active only when logged in and session resolved */}
      <Stack.Protected guard={!!session && !isLoading}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

const RootLayout: React.FC = () => {
  // WEB-RELOAD RE-ARM: a browser reload keeps the target's persisted session
  // but wipes the in-memory impersonation store. Restore banner + Exit context
  // from the tab-scoped sessionStorage snapshot (no-op on native). Once.
  useEffect(() => {
    rearmImpersonationAfterReload();
  }, []);

  // Make the Android system navigation bar fully transparent so React Navigation
  // can render the tab bar edge-to-edge and apply its own safe-area padding.
  // This works in tandem with android.navigationBarColor = "#00000000" in app.json
  // and with plugins/withSystemBars.js (which disables the OS contrast scrim).
  useEffect(() => {
    if (process.env.EXPO_OS === 'android') {
      void NavigationBar.setPositionAsync('absolute').catch(() => {});
      void NavigationBar.setBackgroundColorAsync('#00000000').catch(() => {});
    }
  }, []);

  // Nav-bar ICON appearance is theme-aware.
  //
  // It used to be a hardcoded setButtonStyleAsync('dark') inside the effect
  // above. Dark icons are only correct on a LIGHT bar, so in dark mode the
  // system nav icons were dark-on-dark (effectively invisible), and OEM themes
  // that force high-contrast navigation often drew a white block behind them —
  // the reported "ugly white rectangle separated from the app". Combined with
  // the OS contrast scrim this produced a detached strip in BOTH themes.
  //
  // useSystemBars re-applies the correct icon style on every light↔dark change;
  // the theme-level default is seeded by plugins/withSystemBars.js.
  const isDarkScheme = useColorScheme() === 'dark';
  useSystemBars(isDarkScheme);

  // WEB ONLY: the browser/OS light<->dark preference changing while the app is
  // open does not re-render screens that are already mounted (new screens are
  // fine). Follow the device by remounting the app content when it changes.
  // No setting, no stored preference, no forced scheme.
  const [webSchemeKey, setWebSchemeKey] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setWebSchemeKey(mq.matches ? 'dark' : 'light');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return (
    // I18nProvider is OUTERMOST so every screen/component can call useTranslation()
    // and so the active locale is seeded from the device BEFORE the first child
    // renders (the tab registry and any module-level t() calls read it too).
    // It also applies the RTL direction once on mount (may require a native
    // reload — see applyRTL).
    <I18nProvider>
    {/* SafeAreaProvider MUST be at root — provides insets to every useSafeAreaInsets()
        call throughout the entire app. Without it, insets.top/bottom return 0 on Android. */}
    <SafeAreaProvider>
      {/* NOTE: keep the child on its own line. JSX whitespace that sits on a
          single line is preserved by Babel as a literal text child, and React
          Native throws "Unexpected text node: … A text node cannot be a child
          of a <View>." — the whitespace prints as nothing, which is how this
          surfaced on device. A newline-containing run is stripped instead. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SessionProvider>
            <SessionMaintenanceBinder />
            <SecurityProvider>
            {/* RootScreenCapture: iOS screenshot protection from app launch (before login) */}
            <RootScreenCapture />
            {/* ForceUpdateGate wraps ALL content — runs before auth, before navigation */}
            <ForceUpdateGate>
              {/* MaintenanceGate: server-authoritative 503 maintenance state —
                  above navigation, below the update gate. Never shown offline. */}
              <MaintenanceGate>
                <ToastProvider>
                  <React.Fragment key={webSchemeKey}>
                  <View style={{ flex: 1 }}>
                    {/* Impersonation banner — shown above everything when Login As is active */}
                    <ImpersonationBanner />
                    <RootLayoutNav />
                  </View>
                  {/* Recent Apps protection: opaque overlay on inactive/background */}
                  <SecureAppOverlay />
                  </React.Fragment>
                  <PortalHost />
                </ToastProvider>
              </MaintenanceGate>
            </ForceUpdateGate>
          </SecurityProvider>
        </SessionProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
    </I18nProvider>
  );
};

// Binds the AUTH lifecycle to maintenance re-evaluation: the moment a session
// becomes present (restore or fresh login), the service re-decides the
// verdict with the SERVER-computed exemption evidence. This is what lets a
// freshly installed Super Admin sign in while maintenance is ON and land in
// the normal app (no 503 ever reaches them, so nothing else would clear the
// verdict), and what upgrades the unauthenticated AUTH_AVAILABLE verdict to
// the full gate for a just-signed-in normal user.
function SessionMaintenanceBinder() {
  const { session, isLoading } = useSession();
  useEffect(() => {
    if (isLoading) return; // decide only with the real session state
    if (session) void reevaluateMaintenanceAfterAuth();
  }, [session?.user?.id, isLoading]);
  return null;
}

export default RootLayout;
