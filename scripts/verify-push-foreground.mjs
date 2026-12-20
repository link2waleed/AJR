#!/usr/bin/env node
/**
 * Notifications that arrive while the app is open:  part of npm run verify:push
 *
 * Runs the real src/services/NotificationService.js with fake expo-notifications
 * and Firebase Messaging, "delivers" Circle pushes while the app is open, and
 * checks they are shown (Android) and that the app asks to show every
 * notification with a banner and sound while open (both platforms).
 */
const { default: NotificationService } = await import('../src/services/NotificationService.js');
const N = await import('./prayer-times/harness/stubs/expo-notifications.mjs');
const { messageListeners } = await import('./prayer-times/harness/stubs/messaging.mjs');

let failures = 0;
let checks = 0;
const print = console.log.bind(console);
console.log = console.warn = () => { };
const ok = (cond, msg) => {
    checks++;
    print(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const deliver = async (msg) => { await Promise.all([...messageListeners].map((cb) => cb(msg))); await settle(); };
const nudge = {
    notification: { title: 'Quran Circle', body: 'Alice sent you a nudge 🤲' },
    data: { type: 'circle_nudge', circleId: 'c1' },
};

print('\nWhile the app is open\n');
{
    const behaviour = await N.notificationHandler?.handleNotification({});
    ok(behaviour?.shouldShowBanner && behaviour?.shouldShowList && behaviour?.shouldPlaySound && !behaviour?.shouldSetBadge,
        'every notification (prayer, reminder, Circle) is shown with a banner and sound while the app is open');
    ok(!('shouldShowAlert' in (behaviour || {})), 'uses the current option names (no deprecated shouldShowAlert warning)');
}

globalThis.__platform = 'android';
{
    N.scheduled.length = 0;
    const stop = NotificationService.startForegroundPushDisplay();
    ok(messageListeners.size === 1, 'Android: listens for pushes that arrive while the app is open');
    await deliver(nudge);
    const shown = N.scheduled.at(-1);
    ok(N.scheduled.length === 1 && shown.content.title === 'Quran Circle' && shown.content.body === 'Alice sent you a nudge 🤲',
        'Android: a Circle nudge arriving while the app is open is shown (before: dropped)');
    ok(shown?.trigger?.channelId === 'ajr_alerts_v6' && !shown.trigger.date && !shown.trigger.seconds,
        'Android: shown at once, on the General Alerts channel (same as when the app is closed)');
    ok(shown?.content.data?.circleId === 'c1' && shown?.content.sound === 'default', 'Android: keeps the push data and plays the alert sound');
    await deliver({ data: { type: 'widget_refresh' } });
    ok(N.scheduled.length === 1, 'Android: silent data-only messages are not shown');
    stop();
    ok(messageListeners.size === 0, 'Android: the listener is removed on cleanup');
}

globalThis.__platform = 'ios';
{
    N.scheduled.length = 0;
    const stop = NotificationService.startForegroundPushDisplay();
    ok(messageListeners.size === 0, 'iPhone: no extra listener (the system shows the push itself), so no duplicates');
    stop();
}

const app = (await import('node:fs')).readFileSync(new URL('../App.js', import.meta.url), 'utf8');
ok(/NotificationService\.startForegroundPushDisplay\(\)/.test(app) && /stopForegroundPush\(\)/.test(app),
    'App.js starts it at launch and stops it on cleanup');

print(failures ? `\n${failures} of ${checks} foreground push check(s) FAILED\n` : `\nAll ${checks} foreground push checks passed\n`);
process.exit(failures ? 1 : 0);
