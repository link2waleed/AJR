# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

AJR ("Deen accountability") is an Expo SDK 54 / React Native 0.81 app (JavaScript, no TypeScript) with Firebase (Auth, Firestore, Messaging, Cloud Functions) and RevenueCat (entitlement `ajr_plus`). Users track prayer, Quran, dhikr and journaling as daily "rings", join private Circles, and receive prayer-time notifications. iOS bundle `com.my.AJR` (Apple Team `PC29FS8HQP`); Android package `com.my.AJR.android`; Firebase project `ajrapp-8398a`.

## Commands

```sh
yarn install                 # postinstall runs patch-package (patches/ must apply)
npx expo start               # Metro for the dev client (if port 8081 is taken, Metro picks another port; open the app with
                             #   xcrun simctl openurl booted "ajr://expo-development-client/?url=http%3A%2F%2Flocalhost%3A<port>")
npx expo run:ios | run:android
npx expo export --platform ios --output-dir /tmp/x   # quick "does the whole app bundle?" check without a device

npm run verify:all           # every test suite (~2.5 min); run before committing
npm run verify:<suite>       # one suite: prayer-accuracy, prayer-dst, prayer-notifications, launch, startup,
                             #   premium, quran-audio, push, rules (needs Firebase CLI + Java 21), and check:large-text
npm run check:large-text     # lint: layouts that break with large system text
LONDON_PRAYER_API_KEY=… npm run fetch:prayer-fixtures -- 2027   # refresh official timetable fixtures

firebase deploy --only functions | firestore:rules
cd android && ./gradlew clean bundleRelease    # signed Play bundle (version from android/app/build.gradle)
```

There is no Jest: tests are plain Node scripts in `scripts/` that print ✓/✗ lines and exit non-zero on failure. To run a single test case, run its script with the same `node --import …` flags as in `package.json` and filter the output.

## Generated native projects — read before touching android/ or ios/

- `android/` and `ios/` are **git-ignored** and produced by `expo prebuild`. The committed sources of truth are `app.json`, `plugins/` (config plugins: `android-widgets`, `android-optional-features`, `ios-xcodeproj-compat`), `targets/widget` (iOS WidgetKit, linked via `@bacons/apple-targets`) and `targets/android-widget` (Kotlin + XML, copied into `android/` by `plugins/android-widgets`). A native change must be made in those sources; mirror it into `android/`/`ios/` only to rebuild without re-running prebuild.
- The Android upload keystore (`android/app/upload-keystore.jks`) and its passwords (in `android/app/build.gradle`) exist only in that ignored folder. Never run `expo prebuild --clean` without backing them up.
- Version numbers live in `app.json` (`ios.buildNumber`, `android.versionCode`) and, for local Gradle builds, also in `android/app/build.gradle`.
- `patches/` patch `react-native` (Text/TextInput `maxFontSizeMultiplier` default 1.3, the app-wide large-text cap) and `@bacons/apple-targets`.

## Architecture

**Startup / routing.** `App.js` wraps `AppNavigator` in `ThemeProvider`, `SubscriptionProvider` and `UpdateProvider`, and calls `bootstrapNotifications()` on launch and on every return to the foreground. `SplashScreen` asks `services/startupRoute.js` (`resolveStartupRoute`) where to go: hard update → wait for Firebase auth restore → `resolveAccessRoute` (grandfathered → RevenueCat → Firestore `isProUser`) → MainApp / Subscription / onboarding. Sign-in and sign-up use the same `resolveAccessRoute`. "Grandfathered" = Firebase account created before `GRANDFATHER_CUTOFF` (2026-07-01) in `services/subscriptionAccess.js`; UI must check `hasPremiumAccess` (not `isProUser`) from `SubscriptionContext`.

**Prayer times (no network API).** `services/prayer/` wraps adhan-js 4.4.6 (pinned): `methods.js` maps country → official method (e.g. US/CA ISNA, SA Umm al-Qura, TR Diyanet, MY JAKIM, ID Kemenag, PK/IN/BD Karachi, GB/IE Moonsighting, default MWL); `time.js` holds DST-safe instant math (`zonedTimeToUtc`, `buildDayInstants`, `projectInstantsToDay`, `getPrayerStatus`); `calculator.js` computes days. `PrayerTimeService` resolves settings (stored method/school/high-latitude rule/adjustments + country from a cached reverse geocode), and in London (auto method) uses the official London Unified timetable via the `londonPrayerTimes` Cloud Function (downloaded days are kept on the phone). Always work with exact instants (`instants`, `nextFajrAt`, `previousIshaAt`), not HH:MM strings. Calculation settings sync to `users/{uid}/onboarding-info/{uid}.prayerCalculation`; any settings change goes through `PrayerTimeService.applySettingsChange()` (clears caches, syncs, reschedules notifications).

**Home data flow.** `context/ThemeContext.js` owns location, prayer data, city, weather and the day/evening theme. On mount it shows the saved day snapshot (`StorageService.getDaySnapshot`, valid only for same day, place ~1 km, DST state and device timezone), then `evaluateTheme()` recalculates. `LocationService.getLocationFast()` returns the saved location immediately and takes a GPS fix in the background; `onSignificantMove` (≥1 km) triggers recalculation and notification rebooking. Sunrise counts as "next" (`getStatusForData(..., { includeSunrise: true })`) on Home, Prayer Times and widgets, but never as the current prayer.

**Notifications** (`services/NotificationService.js`, expo-notifications):
- All prayer bookings go through one queue (`_enqueuePrayerJob`); `resyncPrayerNotifications()` is the entry point everywhere. It builds the full new set **before** cancelling the old one; if prayer times can't be calculated, existing notifications are kept.
- Choices come from the account (`onboarding-info.prayer`: `{fajr…isha: {enabled, soundMode, reminderEnabled}, sunrise: {enabled}?, soundMode}`), with a copy on the phone for offline use and for before sign-in is restored. Sign-out and account deletion call `clearPrayerNotificationsForSignOut()`.
- Only the soonest 62 are booked (iOS keeps 64 pending; 2 are the repeating ring reminders). Yesterday is included (Isha after midnight, Isha reminder before Fajr).
- The athan sound is used only at the five prayer start times. Reminders ("20 min left") use the system sound. Sunrise is always the beep (system) sound, worded "Sunrise at 7:24 am" / "🕌 View prayer times in City, CC". `isSunriseOn()`: an explicit setting wins; when unset, Sunrise is on if any prayer is on.
- Android channels are versioned (`CHANNEL_VERSION`, currently `v6`). A channel's sound can't change after creation, so changing a sound means bumping the version and adding old IDs to `OLD_CHANNEL_IDS`.
- `getDeliveryProblem()` + `components/NotificationHealthBanner` warn when phone settings block notifications.

**Push (Circles).** FCM tokens are stored in `users/{uid}/private/push` (owner-only in `firestore.rules`; the root user doc is readable by every signed-in user, so never put tokens there). `startPushTokenSync()` saves the token on every sign-in and on token refresh. Cloud Functions in `functions/index.js` (Node 24, v2): `onCircleJoinRequestV2`, `onCircleNudge` (via the shared `sendToUsers`: all devices, skips pending members, removes dead tokens, channel `ajr_alerts_v6`), and `londonPrayerTimes` (proxy; API key in secret `LONDON_PRAYER_API_KEY`). Nudges are 3 fixed messages; there is no free-text messaging.

**Widgets.** `services/WidgetService.js` builds a payload containing an up to 8-day "next" schedule (Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha). It writes it to the iOS App Group `group.team886wd44fqb.ajr.app` (ExtensionStorage) or to Android `NativeModules.AJRWidgetBridge`. The native widgets just show the first schedule entry after "now", so the logic stays in JS.

**Other.** `hooks/useAudioPlayer.js` (Quran player; follows real player status, recovers players the OS discarded in the background). `update-screens/` (hard/soft update via a remote JSON config). `utils/responsive.js` (`wpx`/`hpx`/`fs`) for all sizes. `src/data/` holds bundled content (hadith, daily themes, weekly challenges, surah/juz data).

## Tests and harnesses

- `scripts/prayer-times/harness/` — Node module hooks that stub React Native, Expo, Firebase and AsyncStorage so the real services run in Node. Tests reach lazy `require()` calls through `globalThis.require`. They use a fake clock (`globalThis.Date` override) and set `process.env.TZ` to emulate the phone's timezone.
- `scripts/ui-harness/` — a minimal fake React (`renderHook`) plus native fakes, for testing hooks/contexts (`verify-quran-audio`, `verify-premium`).
- `verify-notifications.mjs` includes a 22-city × 4-week simulation that drives the real `App.js` `bootstrapNotifications` (extracted from source) and checks every booked notification every 10 minutes. Several tests also make static checks on screen source code (e.g. that "Upcoming"/"Next" wording stays consistent between Home and both widgets, and that the "Upcoming"/"Upgrade" UI uses `hasPremiumAccess`). If you rename those code paths, update the tests too.
- When fixing a bug, prove the new test fails on the old code (temporarily restore the old file, run, then restore the fix).

## Conventions and gotchas

- Large text: put `flexShrink: 1` on text that sits next to other elements in a row. Fixed-size glyphs/numbers use `maxFontSizeMultiplier={1}`. Add a `large-text-ok` comment only for an intentional exception. `check:large-text` enforces this.
- Some files use CRLF line endings (e.g. `src/hooks/*`, `src/data/surahData.js`, `src/components/RowItem.js`); preserve them when editing.
- The header comment in `FirebaseService.js` describing `prayer` as booleans is outdated; the real shape is the per-prayer object above.
- Root-level `*.md` plan/task/walkthrough files are historical working notes, not current documentation.
- Don't commit the local debug files `functions/get-tokens.js`, `functions/test-log.js`, `test-date.js` or `package-lock.json` (the project uses `yarn.lock`).
