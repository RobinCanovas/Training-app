# Training App

A mobile-first progressive web app to plan and track strength training, running and nutrition over a structured multi-week program, with progression suggestions, adaptive calorie targets, statistics and automatic backups. Everything runs in the browser, in French: no server, no account.

**Live demo:** https://robincanovas.github.io/Training-app/ (on iPhone: Safari → Share → *Add to Home Screen*)

<p>
  <img src="docs/screenshots/today.png" width="24%" alt="Today screen">
  <img src="docs/screenshots/gym-log.png" width="24%" alt="Gym log with rest timer">
  <img src="docs/screenshots/run-log.png" width="24%" alt="Run log">
  <img src="docs/screenshots/stats.png" width="24%" alt="Statistics (sample data)">
</p>

## Features

- **Today** – a "now" card with the next thing to do, meal checklist with late-meal alerts, hydration, daily weigh-in, "how I feel" check-in, weekly goals and streak, and a day navigator to fill in past days.
- **Training** – gym log with double-progression suggestions, a rest timer and a "finish session" summary; run log (pace, elevation, heart rate, calories); paste a Strava-style summary or import a CSV/JSON; a multi-week plan in three phases (foundations, overload, intensification). Swap any exercise for an alternative grouped by muscle (the last load used is shown), or add extra exercises to a session.
- **Calories** – edit the real calories of any planned meal or log a free meal. Enter only your steps: active calories are estimated from height and weight, then calibrated on your own data, and the daily target adapts. Quick entry with portions (½ to 3×), shortcuts for common foods and meals eaten out, and "ideas to fill" that suggest a meal closing the gap to the day's targets.
- **Nutrition** – day types, quick recipes, a weekly shopping-list generator and meal alarms (exportable as an `.ics` calendar file).
- **Health** – equipment checklist, blood-test tracker (baseline vs week 12), body measurements every 4 weeks.
- **Stats** – weight trend against the target curve, lifts, weekly kilometres, pace per run, and a weekly review with coaching rules.
- **Budget** – prices for gear and food, expense log, monthly cap, planned vs actual spending, CSV export.
- **Data safety** – JSON export/import and automatic local backups with one-tap restore.
- **Installable** – web app manifest, home-screen icon, offline support through a service worker, and iPhone safe-area handling.

## Technical notes

- React 18 and Recharts loaded from a CDN, Tailwind CSS, bundled with esbuild into a single HTML page (`docs/index.html`).
- State lives in an external store (`useSyncExternalStore`) persisted in `localStorage`, with JSON export/import. No server, no account.
- Pure calculation modules (`src/lib`) for targets, estimates, parsing and budgeting; end-to-end tests with Playwright on 390 px and 360 px viewports (`test_app.py`).

## Project structure

```
src/
  App.jsx, main.jsx   app shell and entry point
  tabs/               one file per tab (today, training, nutrition, health, stats, budget)
  lib/                pure calculation modules (targets, estimates, parsing, budget)
  data/               programme, foods, nutrition and health data
  store.js            external store persisted in localStorage
docs/                 published page, manifest, service worker and icons
tools/                helper scripts (hosted build, icon page)
build.mjs             esbuild + Tailwind build into dist/
test_app.py           Playwright end-to-end tests
```

## Run locally

```bash
npm install
npm run build        # writes dist/
```

The published page is the build output copied to `docs/index.html` (GitHub Pages: branch `main`, folder `/docs`).

## Tests

The end-to-end tests use Playwright for Python:

```bash
pip install playwright
playwright install chromium
npm test             # builds, then runs test_app.py
```

Screenshots taken during the run are written to `shots/`.

## Disclaimer

This is a personal project, not medical advice. Nutrition and training figures are general guidelines.
