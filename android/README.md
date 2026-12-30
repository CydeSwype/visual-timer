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

- `app/`: the Android app, for Android 8.0 and later.
  - Timer screen: the fill, last-minute glow and overtime in the Calm design,
    light and dark. Time entry has quick picks and a number pad.
  - Alarm: a system alarm-clock alarm, so it rings on time with the phone
    asleep or the app closed. It rings at the alarm volume every 5 seconds for
    a minute, with "Time's up" over the lock screen.
  - Live countdown notification with Pause, +1 min and Stop. On Android 16 it
    asks to be a Live Update (a countdown chip in the status bar).
  - Timers carry on after the app is closed or the phone restarts.

`TimerController` is the one place that changes the timer. It saves the state,
sets the alarm and updates the notification together. No service runs during
the countdown; `RingService` runs only while the alarm rings.

Still to come: tasks and points, settings, focus music, widget.

## Build and test

Open this folder in Android Studio, or use its bundled Java from a terminal:

```
cd android
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
./gradlew :core:test :app:assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.
`./gradlew :core:test` alone needs only a JDK (17 to 24), not the Android SDK.

The app font, `inter.ttf`, is `src/assets/fonts/inter-latin.woff2` converted
to TTF, because Android can't load WOFF2.
