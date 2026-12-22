import React, { useCallback, useEffect } from 'react';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold, useFonts } from '@expo-google-fonts/space-grotesk';
import { useDraftAgain } from './src/store/draft';
import { useVault } from './src/store/vault';
import { usePrefs } from './src/store/prefs';
import { useShareIntake } from './src/share/useShareIntake';
import { useAutoLock } from './src/security/autoLock';
import { applyScreenCapturePolicy, enableAppSwitcherPrivacy } from './src/security/privacy';
import { flushClipboard } from './src/security/clipboard';
import { useBrowserBack } from './src/navigation/browserBack';
import { navigationRef } from './src/navigation/navigationRef';
import { useReminders } from './src/reminders/useReminders';
import { useAssistantLinks } from './src/assistant/useAssistantLinks';
import { useBillReminders } from './src/bills/useBillReminders';
import { useOccasionReminders } from './src/occasions/useOccasionReminders';
import AppNavigator from './src/navigation/AppNavigator';
import OnboardingScreen from './src/screens/OnboardingScreen';
import LockScreen from './src/screens/LockScreen';
import { BootScreen, CoverScreen, FailedScreen, OrphanedScreen } from './src/screens/GateScreens';
import { toast, ToastHost } from './src/ui/Toast';
import { AlertHost } from './src/ui/AlertHost';
import { isWeb, setupPlatform } from './src/platform/setup';
import { useTheme } from './src/theme';
import { IncomingShare } from './src/types';

setupPlatform();

/** Opens the "Forwarded" sheet for the next queued share once the vault is open. */
function useShowPendingShares(ready: boolean, navTick: number) {
  const pending = useVault(s => s.pendingShares);
  useEffect(() => {
    if (!ready || !pending.length || !navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute();
    if (current?.name === 'Forwarded') return;
    navigationRef.navigate('Forwarded', { shareId: pending[0].id });
  }, [ready, pending, navTick]);
}

function Shell() {
  const { c, dark } = useTheme();
  const status = useVault(s => s.status);
  const onboarding = useVault(s => s.onboarding);
  const settings = useVault(s => s.settings);
  const boot = useVault(s => s.boot);
  const lock = useVault(s => s.lock);
  const enqueueShare = useVault(s => s.enqueueShare);
  const loadPrefs = usePrefs(s => s.load);
  const [navReady, setNavReady] = React.useState(false);
  const [navTick, setNavTick] = React.useState(0);
  const [booted, setBooted] = React.useState(false);
  const [covered, setCovered] = React.useState(false);

  // Nothing from the vault is drawn before boot() is done: it may still be open from before Android closed the screen.
  useEffect(() => {
    void loadPrefs();
    void boot().finally(() => setBooted(true));
    void enableAppSwitcherPrivacy();
  }, [boot, loadPrefs]);

  // Screenshots are blocked until the vault says otherwise (lock screen included).
  useEffect(() => {
    void applyScreenCapturePolicy(status !== 'unlocked' || settings.blockScreenshots);
  }, [status, settings.blockScreenshots]);

  useShareIntake(
    useCallback((share: IncomingShare) => enqueueShare(share), [enqueueShare]),
    useCallback(() => toast('Couldn’t read what was shared. Try sharing it again', 'alert-circle'), []),
  );

  useAutoLock({
    // Not during first-run setup: a lock there would strand its last steps.
    enabled: status === 'unlocked' && !onboarding,
    seconds: settings.autoLockSeconds,
    lock: () => {
      setCovered(true);
      void lock().finally(() => setCovered(false));
    },
    onHide: () => setCovered(true),
    onForeground: locking => {
      if (!locking) setCovered(false);
      void flushClipboard();
    },
  });

  const unlocked = booted && status === 'unlocked' && !onboarding;
  useShowPendingShares(unlocked && navReady, navTick);
  useReminders(unlocked && navReady, navTick);
  useAssistantLinks(unlocked && navReady);
  useBillReminders(unlocked && navReady);
  useOccasionReminders(unlocked && navReady);
  useBrowserBack(unlocked && navReady, navTick);
  useDraftAgain(unlocked && navReady, navTick);
  useEffect(() => {
    if (!unlocked) setNavReady(false);
  }, [unlocked]);

  let content: React.ReactNode;
  if (!booted || status === 'booting') content = <BootScreen />;
  else if (status === 'setup' || onboarding) content = <OnboardingScreen />;
  else if (status === 'locked') content = <LockScreen />;
  else if (status === 'orphaned') content = <OrphanedScreen />;
  else if (status === 'failed') content = <FailedScreen />;
  else {
    const base = dark ? DarkTheme : DefaultTheme;
    content = (
      <NavigationContainer
        ref={navigationRef}
        onReady={() => setNavReady(true)}
        onStateChange={() => setNavTick(t => t + 1)}
        theme={{ ...base, colors: { ...base.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.accent } }}
      >
        <AppNavigator />
      </NavigationContainer>
    );
  }

  return (
    <>
      {content}
      {covered && status === 'unlocked' ? <CoverScreen /> : null}
      <ToastHost />
      {isWeb ? <AlertHost /> : null}
    </>
  );
}

export default function App() {
  // Heading font ships inside the app (no download). If it ever fails, text falls back to the system font.
  const [fontsLoaded, fontError] = useFonts({ SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold });
  if (!fontsLoaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}
