# Workout Tracker

A simple gym companion for running your workout plans. Tick off each set as you go, and a big rest timer takes over the screen. It remembers your weights and machine settings from last time and counts how many times you've done each plan this week.

It works with no signal, needs no account, and keeps your data on your phone.

## Get the app

### Android

1. On your phone, open the **[latest release](https://github.com/JSackey101/workout-tracker/releases/latest)** and download **workout-tracker.apk** from the **Assets** list at the bottom.
2. Open the downloaded file. If Android asks, allow your browser or Files app to install apps. If Play Protect warns that it's an unknown app, tap **Install anyway**.
3. Open **Workout**. At your first workout, allow notifications. Your timer then counts down in the notification shade and on the lock screen, and the phone buzzes when it ends.

**To update,** download the APK from the [latest release](https://github.com/JSackey101/workout-tracker/releases/latest) again and open it. The release page lists what's new. Your data is kept.

### iPhone, or any other phone

1. Open **https://jsackey101.github.io/workout-tracker/** in Safari (or Chrome on Android).
2. iPhone: tap **Share → Add to Home Screen**. Android Chrome: tap **⋮ → Install app**.
3. Open it once while you're online. After that it works offline.

The browser version has no notifications. It can only alert you while the app is on screen, so it keeps your screen on during a workout. iPhones don't support vibration here either.

## Using it

**Set up your plans (once)**
1. Go to **Plans → Plan A → Add exercise**.
2. Enter the name, sets × reps, starting weight, rest time, and machine settings such as *seat 4, pin 7*. For planks, treadmill and the like, choose **Timed** and enter a time such as `60`, `1:30` or `20m`.
3. If an exercise is in both plans, add it to the second plan by choosing it from **Use an exercise from another plan**. The two plans then share its weight history and settings.
4. Optionally, set a **weekly target** for the plan, e.g. 2. Home then shows your progress, like **1 / 2**.

To change an exercise later, tap it in the plan. The arrows reorder exercises and ✕ removes one; its history is kept.

**At the gym**
1. On **Home**, tap **Start Plan A**. The plan you're due next is highlighted.
2. Each set starts with the weight and reps from last time. Change them if needed. A new weight on set 1 carries through to the later sets.
3. Tap **✓** when a set is done, or **skip** for a set you're not doing. The rest timer opens full screen, showing what's next. You can **pause** it, add or take off 15 seconds, or skip it. Tap **⌄ Workout** to shrink it to a bar at the bottom. Tap the bar to open it again.
4. For a timed exercise, tap **▶**. You get the same full-screen countdown, and **Done** stops it early and logs the time you actually did.
5. Doing something that isn't in the plan, like a quick treadmill run? Tap **+ Add exercise** at the bottom. It's logged in this workout only. Tick **Also add to Plan A** if you want it in the plan from now on. Added one by mistake? Tap its ✕ (available until you've done a set).
6. Your machine settings show on every exercise. Tap them to edit.
7. Tap **Finish** when you're done. Any sets you didn't tick are logged as skipped.

**Not following a plan today?** On Home, tap **Freestyle workout** and add exercises as you go. Freestyle workouts are counted separately, so they don't affect your Plan A or B totals.

**Timer alerts.** When a timer ends, the phone beeps, vibrates and flashes the screen. On Android you also get a notification, even with the phone locked. If you'd rather keep the timer as a small bar, turn off **Settings → Open timer full screen**.

**Tracking.** **Home** shows how many times you've done each plan this week (Monday to Sunday), plus any freestyle workouts. **History** shows past weeks and every workout's weights and reps.

**Settings.** Change the weight unit, default rest time, beep and vibration, full-screen timer, keeping the screen on during workouts, and the app's accent colour.

## Your data

Everything is stored only on your phone, so back it up now and then: **Settings → Export backup**, then save the file somewhere safe such as Google Drive or iCloud.

- **New phone, or moving between the browser and the Android app:** export on the old one, then use **Import backup** on the new one. Importing replaces everything on that device.
- Uninstalling the app, or clearing the browser's site data, erases your data unless you have a backup.

---

## Development

Plain HTML/CSS/JS at the repo root, with no framework and no build step. This is also what GitHub Pages serves. The Android app wraps the same files with [Capacitor](https://capacitorjs.com).

| Path | What |
|---|---|
| `index.html`, `app.js`, `styles.css` | The app. Data is kept in `localStorage`. |
| `sw.js`, `manifest.webmanifest` | Offline cache and install metadata for the web version |
| `android/`, `capacitor.config.json` | Capacitor Android project |
| `scripts/build-www.mjs` | Copies the web files and plugin bundles into `www/` (generated) for Capacitor |
| `scripts/release.sh` | Builds a signed APK and publishes a GitHub release |
| `android/app/src/main/java/.../TimerNotificationPlugin.java` | Small native plugin for the live countdown notification |
| `tests/e2e.mjs` | Headless Chrome end-to-end tests, including the native layer with mocked plugins |
| `_bmad-output/specs/` | Product spec (BMAD) |

**Run locally and test**

```sh
python3 -m http.server 8765          # http://localhost:8765
node tests/e2e.mjs "$PWD/tests/out"  # needs the server running and Google Chrome
```

**Ship a web change.** Bump `CACHE` in `sw.js`, then push to `main`. Installed copies update on their second launch.

**Android setup (once).**

```sh
brew install openjdk@21 && brew install --cask android-commandlinetools
sdkmanager --sdk_root=$HOME/Library/Android/sdk "platform-tools" "platforms/android-37.0"
npm install
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
```

- `npm run apk` builds a debug APK, which goes to `android/app/build/outputs/apk/debug/`.
- `npm run release` builds a signed release APK and publishes it as GitHub release `v<version>`. Bump `version` in `package.json` first; it also sets the Android version code. The working tree must be clean. Set `RELEASE_NOTES="..."` to write the release notes (Markdown); otherwise a short install note is used.

Edit the web files at the repo root only, never `www/` or `android/app/src/main/assets/`.

**Signing key.** Releases are signed with `~/.config/workout-tracker/release.jks`. `android/keystore.properties`, which is gitignored, points to it. **Back this folder up.** Android only installs an update if it's signed with the same key, so if the key is lost, users have to uninstall (losing their data unless they've exported it) before they can install a new build.
