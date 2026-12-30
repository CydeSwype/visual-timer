# KeyTimer

A calm, keyboard-first visual timer. Type 25, press Return, and see time slip away at a glance. Built for classrooms, for people with ADHD, and for anyone who works better when time is visible.

[![Download on the Mac App Store](https://img.shields.io/badge/Mac_App_Store-Download-000000?style=for-the-badge&logo=apple&logoColor=white)](https://apps.apple.com/app/id6757127749)
[![Add to Chrome](https://img.shields.io/badge/Chrome_Web_Store-Add_to_Chrome-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/ppdaimjdegannlbdhdlcehjlcngcboog)

Free, with no account, no ads and no tracking.

![KeyTimer filling the window as time passes](appstore/screenshots/1-fill-window.png)

## Get KeyTimer

| Where | How |
| --- | --- |
| **Mac** | [Download from the Mac App Store](https://apps.apple.com/app/id6757127749) |
| **Chrome** (and Chromebooks) | [Add to Chrome from the Chrome Web Store](https://chromewebstore.google.com/detail/ppdaimjdegannlbdhdlcehjlcngcboog) |

## What it does

- **See time at a glance.** The whole window fills with color as time passes, or show a slim bar instead. A soft glow starts in the last minute.
- **Start in two keystrokes.** Type `25`, `1:30` or `3h23` and press Return.
- **Focus music, built in.** Nine original tracks play while the timer runs and stop when it stops. Shuffle them, or pick one as your focus cue. Press **M** to turn music on or off. Off by default.
- **Bring your own YouTube.** Paste a link and it plays alongside the timer, pausing when the timer pauses.
- **Plan tasks.** Press **T** and add tasks like `25 Grade essays`, then press **>** to finish one and start the next.
- **Stay on top.** Keep the timer above other windows (Mac setting, or press **F** in Chrome).
- **Focus and Classroom modes**, a short walkthrough on first launch, light and dark themes, and your choice of color.
- **Optional points and streaks** for focused minutes, if you like that kind of nudge.

<p>
  <img src="appstore/screenshots/3-focus-music.png" width="49%" alt="Focus music settings">
  <img src="appstore/screenshots/4-task-list.png" width="49%" alt="Task list">
</p>

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `25`, `1:30`, `3h23` then **Return** | Start a timer |
| **Space** or **P** | Pause or resume |
| **R** | Restart |
| **T** | Open or close the task list |
| **>** | Finish the current task and start the next |
| **M** | Turn focus music on or off |
| **F** | Float the timer on top (Chrome) |
| **?** | Settings |
| **Escape** | Close any open panel |

## Privacy

Your timers, tasks and settings stay on your device. KeyTimer collects nothing. The only time it goes online is when you choose to play a YouTube link.

## For developers

KeyTimer is one codebase that builds both the Chrome extension and the Mac app (Electron).

```
src/        Shared app code (HTML, CSS, JS, music, assets)
extension/  Chrome extension manifest and service worker
desktop/    Electron main process and Mac App Store entitlements
docs/       YouTube player page served by GitHub Pages
scripts/    Build helpers
```

Install dependencies:

```bash
npm ci
```

Run the Mac app from source:

```bash
npm start
```

Package the Chrome extension, then load `dist/extension` with **Load unpacked** at `chrome://extensions`:

```bash
npm run package:extension
```

Build the Mac App Store package (needs the Mac App Store signing certificates in Keychain and the provisioning profile at `build/embedded.provisionprofile`):

```bash
npm run build:desktop:mas
```

Each upload to App Store Connect needs a higher `build.buildVersion` in `package.json`.

## License

ISC. The focus music tracks are original to KeyTimer.
