# Prayer time accuracy checks

Prayer times are calculated on the device (`src/services/prayer/`, built on
[adhan-js](https://github.com/batoulapps/adhan-js)). Each country uses its
religious authority's method (`methods.js`), and users can override it in
**Profile → Calculation Method**.

```sh
npm run verify:prayer-times           # runs all three suites below
npm run verify:prayer-accuracy        # official timetables + edge cases (verify.mjs)
npm run verify:prayer-dst             # every timezone's DST changes + 41 cities (verify-dst.mjs)
npm run verify:prayer-notifications   # real notification scheduling + account sync (verify-notifications.mjs)
LONDON_PRAYER_API_KEY=… npm run fetch:prayer-fixtures -- 2027   # refresh fixtures
```

`verify-notifications.mjs` runs the app's real `NotificationService`,
`PrayerTimeService` and `StorageService` in Node. The React Native, Expo and
Firebase modules are replaced by in-memory stubs from `harness/`. It checks that
the athan plays only at the five prayer times (never at sunrise, never for
reminders or "beep"), that Asr follows the chosen school around clock changes,
that the Asr school, method and adjustments sync with the user's account
(`users/{uid}/onboarding-info/{uid}.prayerCalculation`), and that the home-screen
widgets always show the right next prayer. For the widgets it replays the
payload with the native widgets' own rule every 10 minutes for 7 days, across
clock changes, including the background refresh.

`fixtures/` holds official timetables (JAKIM, Diyanet, Kemenag, London Unified).
Refresh them once a year, or whenever an authority changes its method, then run
the verification. It fails if accuracy drops below the thresholds in
`verify.mjs`.

Accuracy measured on the 2026 tables:

| Source | Days | Within ±1 min | Within ±2 min |
|---|---|---|---|
| Kemenag (Indonesia, 6 cities) | 912 | 100% | 100% |
| Diyanet (Turkey, 8 cities) | 256 | 100% | 100% |
| JAKIM (Malaysia, 7 zones) | 2,555 | 92–94% | 100% (Isha 86%, Kelantan publishes Isha ~4 min earlier) |
| London Unified | 365 | official table used directly via the `londonPrayerTimes` Cloud Function | |

Edge cases covered: DST transitions, Isha after midnight, polar day and night
(Tromsø, Svalbard, Alaska), the date line (UTC+14 at 157°W), half- and
quarter-hour offsets, Umm al-Qura's Ramadan Isha, user adjustments, and Hijri dates.
