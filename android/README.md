# KeyTimer for Android

A native Android version of KeyTimer, written in Kotlin with Jetpack Compose.
The plan (scope, milestones, Play Store steps) is in the "KeyTimer for Android: plan" doc.

## What's here so far

- `core/`: the timer, typed time entry and points rules, ported from
  `src/main.js` to plain Kotlin with no Android code. It has unit tests, and
  runs on any machine with a JDK.
  - `TimerEngine`: wall-clock countdown, pause/resume, restart, +1 min,
    overtime count-up, the last-minute glow rule (last 60 s, or the last
    quarter of a short timer), and a saved state that keeps counting while the
    app is closed.
  - `TimeInput` / `TimeFormat`: "25", "1:30", "3h23", capped at 999 minutes;
    clock text like "05:00" and "-00:42".
  - `PointsLedger`: one point per running task minute (with carry-over across
    pauses), daily totals, and streaks against the daily goal (default 100).

The Android app module (timer screen, alarm, live notification, widget,
focus music) builds on `core` and comes next.

## Run the tests

```
cd android
gradle :core:test
```
