# Workout Tracker

Offline phone web app for running Plan A / Plan B gym sessions: checklist, rest timer, session stopwatch, machine settings, weight prefill, weekly counts, JSON backup.

Spec: `_bmad-output/specs/spec-workout-tracker/SPEC.md`

## Run locally

```sh
python3 -m http.server 8765   # then open http://localhost:8765
```

No build step and no dependencies. Plain HTML/CSS/JS. Data lives in the browser's localStorage.

## Put it on your phone

Install and offline use need HTTPS, so host it (GitHub Pages is free):

1. Push this repo to GitHub, then go to **Settings → Pages → Deploy from branch → `main` / root**.
2. Open the Pages URL on your phone. On iPhone (Safari): **Share → Add to Home Screen**. On Android (Chrome): **⋮ → Install app**.
3. Open the app once while online. After that it works with no signal.

Data is stored per device and per browser. Use **Settings → Export backup** now and then.

## Android app (APK)

Same code, packaged with [Capacitor](https://capacitorjs.com). In the app, rest and timed-set alerts arrive as system notifications even when the phone is locked, and vibration uses the phone's own vibration API.

One-time setup (already done on this Mac):

```sh
brew install openjdk@21 && brew install --cask android-commandlinetools
sdkmanager --sdk_root=$HOME/Library/Android/sdk "platform-tools" "platforms/android-37.0"
npm install
```

Build:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
npm run apk     # → android/app/build/outputs/apk/debug/app-debug.apk
```

`npm run apk` copies the web files into `www/` (generated) along with the plugin scripts, syncs them into `android/`, and runs Gradle. Edit the web files at the repo root, never `www/` or `android/app/src/main/assets`.

Install: copy the APK to the phone and open it (allow "install unknown apps"), or with USB debugging on run `$ANDROID_HOME/platform-tools/adb install -r android/app/build/outputs/apk/debug/app-debug.apk`. Allow notifications when asked at your first workout.

The app keeps its own data, separate from the browser version. Use Export, then Import, to move your history across.

## Shipping changes

Bump `CACHE` in `sw.js` (e.g. `workout-v2`) so installed copies pick up the new files. The update lands on the second launch.

## Tests

```sh
python3 -m http.server 8765 &
node tests/e2e.mjs "$PWD/tests/out"   # headless Chrome; screenshots land in tests/out/shots
```
