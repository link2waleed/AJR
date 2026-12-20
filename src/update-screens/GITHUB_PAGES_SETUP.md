# GitHub Pages Setup Guide for AJR Update Config

> **Current setup:** the config is at https://github.com/link2waleed/ajr-config, served at
> https://link2waleed.github.io/ajr-config/config.json (`REMOTE_CONFIG_URL` in `UpdateService.js`).
> To change it, edit `config.json` there and commit. Builds 32 and older still read the earlier
> copy at https://ahmed-rna.github.io/ajr-config/config.json: a forced update for those users
> has to be switched on in that repo. The steps below are for setting up a new copy.

This is a one-time setup. After this, you control updates by editing a single JSON file on GitHub's website — no coding needed.

---

## Step 1 — Create the GitHub Repo

1. Go to [github.com](https://github.com) and sign in
2. Click **"New"** (the green button at the top left)
3. Repository name: `ajr-config`
4. Set it to **Public** (required for GitHub Pages free hosting)
5. Check **"Add a README file"**
6. Click **"Create repository"**

---

## Step 2 — Create the Config File

1. In your new repo, click **"Add file"** → **"Create new file"**
2. Name it exactly: `config.json`
3. Paste this content (replace `<YOUR_IOS_APP_ID>` with your real App Store numeric ID):

```json
{
  "hardUpdate": {
    "enabled": false,
    "title": "Update Required",
    "message": "A critical update is available. Please update the app to continue using AJR.",
    "androidUrl": "https://play.google.com/store/apps/details?id=com.my.AJR.android",
    "iosUrl": "https://apps.apple.com/app/id<YOUR_IOS_APP_ID>"
  },
  "softUpdate": {
    "enabled": false,
    "title": "New Update Available",
    "message": "We've added new features to enhance your spiritual journey. Update now!",
    "androidUrl": "https://play.google.com/store/apps/details?id=com.my.AJR.android",
    "iosUrl": "https://apps.apple.com/app/id<YOUR_IOS_APP_ID>"
  }
}
```

4. Click **"Commit changes"** (bottom of page)

---

## Step 3 — Enable GitHub Pages

1. In your repo, go to **Settings** tab
2. Scroll down to **"Pages"** in the left sidebar
3. Under **"Source"**, select **"Deploy from a branch"**
4. Branch: `main`, Folder: `/ (root)`
5. Click **Save**

Wait ~1 minute. Your config will be live at:
```
https://YOUR_GITHUB_USERNAME.github.io/ajr-config/config.json
```

---

## Step 4 — Connect App to Your URL

Open `src/update-screens/UpdateService.js` and update line 30:

```js
const REMOTE_CONFIG_URL =
    'https://YOUR_GITHUB_USERNAME.github.io/ajr-config/config.json';
```

Replace `YOUR_GITHUB_USERNAME` with your actual GitHub username.

---

## How to Trigger an Update (After Setup)

1. Go to your `ajr-config` repo on GitHub
2. Click `config.json`
3. Click the **pencil ✏️ edit icon**
4. Change `"enabled": false` to `"enabled": true`
5. Click **"Commit changes"**
6. Within ~60 seconds, the app will show the update screen to all users

### Hard Update (forced):
```json
"hardUpdate": { "enabled": true, ... }
```
→ Full-screen gate, user **cannot dismiss**, must update.

### Soft Update (optional nudge):
```json
"softUpdate": { "enabled": true, ... }
```
→ Slide-up modal, user **can dismiss** and continue using the app.

### Turn off update:
Set `"enabled": false` and commit — update screen disappears immediately.

---

## Islamic Date Correction (Saudi moon sighting)

AJR follows Saudi Arabia's **Umm al-Qura** calendar, which is calculated in advance.
When Saudi Arabia announces a month start that differs from it (e.g. the moon is not
seen and the month is completed to 30 days), add `hijriCorrection` to `config.json`:

```json
"hijriCorrection": { "days": -1, "from": "2027-02-08" }
```

| Field | Meaning |
|---|---|
| `days` | `-1`: the month began a day **later** than the app shows (dates move a day back). `+1`: it began a day **earlier**. Only -2 to 2. |
| `from` | First Gregorian day (`YYYY-MM-DD`) it applies. Optional. |
| `until` | Last Gregorian day it applies (included). Optional: without it, it stays until removed. |

Example: the app says Ramadan starts Mon 8 Feb 2027, but Saudi Arabia announces Tue 9 Feb.
Set `{ "days": -1, "from": "2027-02-08" }` (the first day the app is wrong): 8 Feb becomes
30 Sha'ban and 9 Feb 1 Ramadan. When the next month is announced, check the app's dates
again: set `until` to the last day that needed the correction, or change `days`.

It moves everything that uses the Islamic date: the Hijri date on Home and Prayer Times,
Ramadan/Eid banners and pop-ups, the Ramadan journal prompt and daily challenge, the
White Days pop-up and notification. Apps pick it up at launch and when reopened
(at most every hour) and keep it offline. Remove the field, or set
`"hijriCorrection": []`, to go back to Umm al-Qura. A typo (e.g. `"days": 5`) is ignored.

---

## Free Access for Everyone (e.g. Ramadan)

Switches the paywall off for everyone between two dates (build 33 and later).
Add `freeAccess` to `config.json`:

```json
"freeAccess": { "from": "2027-02-07", "until": "2027-03-10" }
```

| Field | Meaning |
|---|---|
| `from` | First free day (`YYYY-MM-DD`, the phone's own date). Optional: without it, free from now. |
| `until` | Last free day (included). Optional: without it, free until you remove the field. |

While it is on:
- Nobody is sent to the paywall: not at app start, not after sign-in, not at the end of onboarding.
- Every feature is open. Profile shows **AJR Premium: "Free for everyone until 10 Mar"** with a **Free** badge.
- Tapping that card still shows the plans, with a note that AJR is free until that date,
  so people can subscribe before it ends.
- Paying subscribers are not affected: their subscription and billing carry on as usual.

When it ends (the day after `until`, or when you remove the field), people without a
subscription see the paywall the next time they open the app.

Apps read it at launch (before deciding on the paywall) and when reopened (at most every
hour), and keep it offline. Remove the field, or add `"enabled": false`, to switch it off
early. A typo (e.g. a date not written `YYYY-MM-DD`, or `from` after `until`) is ignored,
so the paywall stays: check the app after editing.

---

## Finding Your iOS App Store ID

1. Open the App Store on your iPhone
2. Find your AJR app → tap **Share** → **Copy Link**
3. The link looks like: `https://apps.apple.com/app/id123456789`
4. The number after `id` is your App ID — paste it into both JSON fields

