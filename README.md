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

## Shipping changes

Bump `CACHE` in `sw.js` (e.g. `workout-v2`) so installed copies pick up the new files. The update lands on the second launch.

## Tests

```sh
python3 -m http.server 8765 &
node tests/e2e.mjs "$PWD/tests/out"   # headless Chrome; screenshots land in tests/out/shots
```
