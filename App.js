import React, { useEffect, useRef } from 'react';
import { View, ActivityIndicator, AppState } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import {
  LibreBaskerville_400Regular,
  LibreBaskerville_700Bold,
  LibreBaskerville_400Regular_Italic
} from '@expo-google-fonts/libre-baskerville';
import {
  Jost_300Light,
  Jost_400Regular,
  Jost_500Medium
} from '@expo-google-fonts/jost';
import { CormorantGaramond_500Medium } from '@expo-google-fonts/cormorant-garamond';

import './src/services/FirebaseInit'; // Firebase init first
import AppNavigator from './src/navigation/AppNavigator';
import { ThemeProvider, SubscriptionProvider, UpdateProvider } from './src/context';
import auth from '@react-native-firebase/auth';
import NotificationService from './src/services/NotificationService';
import { waitForAuthRestored } from './src/services/startupRoute';
import HijriCorrection from './src/services/hijriCorrection';

// Islamic-date correction from the remote config (Saudi moon-sighting announcements):
// load the copy saved on the phone straight away, before the first screen uses dates.
HijriCorrection.ready();

// ── Prayer notifications on every app start and return to the app ────────────
// Rebooks the next 6 days from the saved choices (account, or the copy on the
// phone when offline). The current notifications are only replaced once the
// new set has been calculated, so a failed refresh never leaves none.
async function bootstrapNotifications() {
  try {
    console.log('[APP] Refreshing prayer notifications...');
    // At launch Firebase may not have restored the sign-in yet; wait briefly so
    // the account's latest choices are used (the saved copy covers the rest).
    await waitForAuthRestored(auth(), 5000);
    // White Days dates follow the corrected Islamic calendar; a newer correction
    // downloaded in the background reschedules them itself.
    await HijriCorrection.refresh();
    await NotificationService.resyncPrayerNotifications();
  } catch (err) {
    // Non-blocking — notifications are best-effort
    console.warn('[APP] Prayer notification refresh failed:', err?.message, err);
  }
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Uthmanic: require('./assets/fonts/Uthmanic.otf'),
    LibreBaskerville_400Regular,
    LibreBaskerville_700Bold,
    LibreBaskerville_400Regular_Italic,
    Jost_300Light,
    Jost_400Regular,
    Jost_500Medium,
    CormorantGaramond_500Medium,
  });
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    bootstrapNotifications();
    // Save this device's FCM token on every sign-in and whenever it rotates
    // (a one-off call at launch ran before auth was restored, leaving tokens unsaved/stale)
    const stopPushTokenSync = NotificationService.startPushTokenSync();
    // Android: show Circle pushes that arrive while the app is open
    const stopForegroundPush = NotificationService.startForegroundPushDisplay();
    // Clear badge on initial mount
    NotificationService.clearBadge();
    return () => {
      stopPushTokenSync();
      stopForegroundPush();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasInBackground = appStateRef.current === 'background' || appStateRef.current === 'inactive';
      if (wasInBackground && nextState === 'active') {
        // Re-bootstrap on foreground so time/location changes re-schedule notifications.
        bootstrapNotifications();
        // Clear badge on foreground
        NotificationService.clearBadge();
      }
      appStateRef.current = nextState;
    });

    return () => {
      subscription.remove();
    };
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#000000" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <UpdateProvider>
        <ThemeProvider>
          <SubscriptionProvider>
            <StatusBar style="light" />
            <AppNavigator />
          </SubscriptionProvider>
        </ThemeProvider>
      </UpdateProvider>
    </SafeAreaProvider>
  );
}
