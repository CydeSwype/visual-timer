// Focus music: optional background music that plays while the timer runs.
//
// Off by default. When it's on, music starts when the timer runs, fades out
// when it's paused, and stops when the timer finishes or is reset.
//
// Two sources:
// - KeyTimer tracks: nine loops bundled with the app (src/music). Pick one to
//   loop it every time (a cue to focus), or shuffle them, each looping a few
//   times before crossfading into the next. Works offline.
// - A YouTube video the user pastes. It plays on its own (a youtube.com tab
//   in Chrome, a small window in the Mac app), in step with the timer. Ads
//   may play for people without YouTube Premium.
//
// This file only watches main.js's timer state (interval, timer_paused,
// timer_is_complete), so main.js doesn't need to call into it.
(function () {
  // Exact loop length of each file, in seconds. AAC files carry a little
  // encoder padding at the end (and sometimes silence at the start), so the
  // player loops between these points rather than over the whole buffer.
  var LOOP_SECONDS = {
    "music/Deep_Work_Groove.m4a": 2663999 / 48000,
    "music/Deep_Work_Groove_1.m4a": 2160000 / 48000,
    "music/Steady_Pulse.m4a": 2279039 / 48000,
    "music/Steady_Pulse_1.m4a": 3038208 / 48000,
    "music/Steady_Pulse_x_Deep_Work_Groove_Mashup.m4a": 5696736 / 48000,
    "music/Steady_Warmth.m4a": 1524000 / 48000,
    "music/Warm_Tape_Saturation.m4a": 3156096 / 48000,
    "music/Steady_Hope.m4a": 4253760 / 48000,
    "music/Rain_on_the_Strings.m4a": 3897264 / 48000,
  };
  var TRACKS = Object.keys(LOOP_SECONDS);
  // Names shown in settings, in the order they're listed
  var TRACK_NAMES = [
    ["music/Steady_Pulse.m4a", "Steady Pulse"],
    ["music/Steady_Pulse_1.m4a", "Steady Pulse 2"],
    ["music/Deep_Work_Groove.m4a", "Deep Work Groove"],
    ["music/Deep_Work_Groove_1.m4a", "Deep Work Groove 2"],
    ["music/Steady_Pulse_x_Deep_Work_Groove_Mashup.m4a", "Pulse and Groove Mashup"],
    ["music/Steady_Warmth.m4a", "Steady Warmth"],
    ["music/Warm_Tape_Saturation.m4a", "Warm Tape Saturation"],
    ["music/Steady_Hope.m4a", "Steady Hope"],
    ["music/Rain_on_the_Strings.m4a", "Rain on the Strings"],
  ];
  var SHUFFLE = "shuffle";
  var PREVIEW_SECONDS = 15;
  var STORAGE_KEY = "focus_music";
  var MIN_TRACK_SECONDS = 150; // play each track at least this long before moving on
  var CROSSFADE_SECONDS = 4;
  var FADE_SECONDS = 0.8;

  var settings = load_settings();

  function load_settings() {
    var s = {};
    try {
      s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
    } catch (e) {}
    return {
      enabled: s.enabled === true,
      source: s.source === "youtube" ? "youtube" : "builtin",
      youtube_id: typeof s.youtube_id === "string" ? s.youtube_id : "",
      volume: typeof s.volume === "number" ? s.volume : 60,
      // "shuffle", or one track to loop every time
      track: TRACKS.indexOf(s.track) >= 0 ? s.track : SHUFFLE,
    };
  }

  function save_settings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {}
  }

  function doc() {
    return typeof ui_doc === "function" ? ui_doc() : document;
  }

  // ---- Timer state -------------------------------------------------------
  // "running", "paused" or "stopped" (finished, or not started)
  function timer_state() {
    if (typeof timer_is_complete !== "undefined" && timer_is_complete === 1) return "stopped";
    if (typeof interval !== "undefined" && interval) return "running";
    if (typeof timer_paused !== "undefined" && timer_paused) return "paused";
    return "stopped";
  }

  // ---- Bundled tracks (Web Audio, with an <audio> fallback) --------------
  var ctx = null;
  var master = null;
  var buffers = {};
  var current = null; // { src, gain, track, startedAt, duration, el }
  var order = [];
  var builtin_state = "stopped";
  var use_elements = false; // fall back to <audio> if fetch/decode isn't possible (e.g. file:// pages)

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function looping_one() {
    return settings.track !== SHUFFLE;
  }

  function next_track() {
    if (looping_one()) return settings.track;
    if (!order.length) order = shuffle(TRACKS);
    var t = order.shift();
    if (current && t === current.track && TRACKS.length > 1) {
      order.push(t);
      t = order.shift();
    }
    return t;
  }

  function ensure_context() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = settings.volume / 100;
    master.connect(ctx.destination);
    return ctx;
  }

  function load_buffer(track) {
    if (buffers[track]) return Promise.resolve(buffers[track]);
    return fetch(track)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.arrayBuffer();
      })
      .then(function (data) {
        return new Promise(function (resolve, reject) {
          ctx.decodeAudioData(data, resolve, reject);
        });
      })
      .then(function (buf) {
        buffers[track] = buf;
        return buf;
      });
  }

  // Some decoders keep the AAC encoder delay as silence at the start
  function leading_silence(buf) {
    var data = buf.getChannelData(0);
    var limit = Math.min(data.length, 8192);
    for (var i = 0; i < limit; i++) {
      if (Math.abs(data[i]) > 1e-4) return i / buf.sampleRate;
    }
    return 0;
  }

  // Starts a track at gain 0 and ramps it up over `fade` seconds
  function start_track(track, fade) {
    if (use_elements) return Promise.resolve(start_element(track, fade));
    return load_buffer(track).then(
      function (buf) {
        if (builtin_state !== "playing") return null;
        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true; // each file is a seamless loop
        var offset = leading_silence(buf);
        var length = Math.min(LOOP_SECONDS[track] || buf.duration, buf.duration - offset);
        src.loopStart = offset;
        src.loopEnd = offset + length;
        var gain = ctx.createGain();
        var now = ctx.currentTime;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(1, now + fade);
        src.connect(gain);
        gain.connect(master);
        src.start(0, offset);
        return { src: src, gain: gain, track: track, startedAt: now, duration: length };
      },
      function () {
        use_elements = true;
        return start_element(track, fade);
      },
    );
  }

  function start_element(track, fade) {
    var el = new Audio(track);
    el.loop = true;
    el.volume = 0;
    el.play().catch(function () {});
    var item = { el: el, track: track, startedAt: Date.now() / 1000, duration: 60 };
    el.addEventListener("loadedmetadata", function () {
      item.duration = el.duration || 60;
    });
    ramp_element(el, settings.volume / 100, fade);
    return item;
  }

  function ramp_element(el, to, seconds, done) {
    var from = el.volume;
    var steps = Math.max(1, Math.round(seconds * 20));
    var i = 0;
    var id = setInterval(function () {
      i++;
      el.volume = Math.min(1, Math.max(0, from + ((to - from) * i) / steps));
      if (i >= steps) {
        clearInterval(id);
        if (done) done();
      }
    }, 50);
  }

  function fade_out_item(item, seconds) {
    if (!item) return;
    if (item.el) {
      ramp_element(item.el, 0, seconds, function () {
        item.el.pause();
      });
      return;
    }
    var now = ctx.currentTime;
    item.gain.gain.cancelScheduledValues(now);
    item.gain.gain.setValueAtTime(item.gain.gain.value, now);
    item.gain.gain.linearRampToValueAtTime(0.0001, now + seconds);
    try {
      item.src.stop(now + seconds + 0.05);
    } catch (e) {}
  }

  function now_seconds() {
    return use_elements || !ctx ? Date.now() / 1000 : ctx.currentTime;
  }

  function builtin_play() {
    if (builtin_state === "playing") return;
    stop_preview();
    if (!use_elements && !ensure_context()) use_elements = true;
    if (builtin_state === "paused" && current) {
      builtin_state = "playing";
      if (current.el) {
        current.el.play().catch(function () {});
        ramp_element(current.el, settings.volume / 100, FADE_SECONDS);
      } else {
        ctx.resume();
        var now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(0.0001, now);
        master.gain.linearRampToValueAtTime(settings.volume / 100, now + FADE_SECONDS);
      }
      return;
    }
    builtin_state = "playing";
    if (ctx) {
      ctx.resume();
      master.gain.setValueAtTime(settings.volume / 100, ctx.currentTime);
    }
    start_track(next_track(), 2).then(function (item) {
      if (item) current = item;
    });
  }

  function builtin_pause() {
    if (builtin_state !== "playing") return;
    builtin_state = "paused";
    if (!current) return;
    if (current.el) {
      var el = current.el;
      ramp_element(el, 0, FADE_SECONDS, function () {
        if (builtin_state === "paused") el.pause();
      });
      return;
    }
    var now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0.0001, now + FADE_SECONDS);
    setTimeout(function () {
      if (builtin_state === "paused") ctx.suspend();
    }, FADE_SECONDS * 1000 + 50);
  }

  function builtin_stop(seconds) {
    if (builtin_state === "stopped") return;
    var was_paused = builtin_state === "paused";
    builtin_state = "stopped";
    if (ctx && !use_elements) {
      if (was_paused) ctx.resume();
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(settings.volume / 100, ctx.currentTime);
    }
    fade_out_item(current, was_paused ? 0.05 : seconds);
    current = null;
  }

  // Moves on to the next track once the current one has played long enough,
  // at a loop boundary, with a crossfade.
  function builtin_tick() {
    if (builtin_state !== "playing" || !current || !current.duration) return;
    if (looping_one()) return; // one chosen track just keeps looping
    var loops = Math.max(2, Math.ceil(MIN_TRACK_SECONDS / current.duration));
    var switch_at = current.startedAt + loops * current.duration - CROSSFADE_SECONDS;
    if (now_seconds() < switch_at || current.switching) return;
    current.switching = true;
    var old = current;
    start_track(next_track(), CROSSFADE_SECONDS).then(function (item) {
      if (!item) return;
      fade_out_item(old, CROSSFADE_SECONDS);
      current = item;
    });
  }

  // The person picked another track (or shuffle) while music is playing:
  // crossfade to it now
  function switch_now() {
    if (builtin_state !== "playing" || !current) return;
    if (looping_one() && current.track === settings.track) return;
    if (!looping_one()) order = [];
    var old = current;
    old.switching = true;
    start_track(next_track(), CROSSFADE_SECONDS).then(function (item) {
      if (!item) return;
      fade_out_item(old, CROSSFADE_SECONDS);
      current = item;
    });
  }

  // ---- Track preview ------------------------------------------------------
  // Plays the first few seconds of a track from settings, so people can pick
  // one without starting the timer. Music that's already playing dips while
  // the preview plays.
  var preview = null; // { el, track, timer }

  function stop_preview() {
    if (!preview) return;
    var p = preview;
    preview = null;
    clearTimeout(p.timer);
    ramp_element(p.el, 0, 0.4, function () {
      p.el.pause();
    });
    if (master && ctx && builtin_state === "playing") {
      master.gain.setTargetAtTime(settings.volume / 100, ctx.currentTime, 0.2);
    }
    if (current && current.el && builtin_state === "playing") ramp_element(current.el, settings.volume / 100, 0.5);
    render_tracks();
  }

  function play_preview(track) {
    var same = preview && preview.track === track;
    stop_preview();
    if (same) return;
    if (master && ctx && builtin_state === "playing") master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15);
    if (current && current.el && builtin_state === "playing") ramp_element(current.el, 0, 0.4);
    var el = new Audio(track);
    el.volume = 0;
    el.play().catch(function () {});
    ramp_element(el, settings.volume / 100, 0.5);
    preview = { el: el, track: track, timer: setTimeout(stop_preview, PREVIEW_SECONDS * 1000) };
    render_tracks();
  }

  function set_volume(v) {
    settings.volume = v;
    if (master && ctx && builtin_state === "playing" && !preview) {
      master.gain.setTargetAtTime(v / 100, ctx.currentTime, 0.05);
    }
    if (current && current.el && builtin_state === "playing") current.el.volume = v / 100;
    if (preview) preview.el.volume = v / 100;
    yt_command("volume", v);
  }

  // ---- YouTube ------------------------------------------------------------
  // Pulls the video id out of watch, youtu.be, shorts, embed and live links.
  // Playlist and Mix parts (list=..., start_radio=...) are dropped.
  function parse_youtube_id(text) {
    text = (text || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
    var url;
    try {
      url = new URL(text);
    } catch (e) {
      return "";
    }
    var host = url.hostname.replace(/^www\.|^m\.|^music\./, "");
    var id = "";
    if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
      else {
        var m = url.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
        if (m) id = m[2];
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
  }

  // ---- YouTube link ---------------------------------------------------------
  // YouTube won't play inside KeyTimer's own pages (Error 153), and its player
  // has to stay visible, which would cover the timer. So the player opens on
  // its own and plays and pauses with the timer: in the Chrome extension, the
  // real youtube.com page in a browser tab; in the Mac app, a small window
  // with a player page we host on GitHub Pages.
  var YT_TAB_KEY = "focus_music_youtube_tab";

  var yt_state = "stopped"; // what the timer wants: "playing", "paused" or "stopped"

  function yt_status(text) {
    var el = doc().getElementById("music_youtube_status");
    if (el) el.textContent = text || "";
  }

  function electron_api() {
    return window.electronAPI && window.electronAPI.musicYoutube ? window.electronAPI : null;
  }

  function has_tabs() {
    return typeof chrome !== "undefined" && chrome.tabs && chrome.runtime && chrome.runtime.id;
  }

  // -- Chrome extension: the real youtube.com page in one reused tab --
  // Opening youtube.com itself (not an embed) means the person's own YouTube
  // sign-in applies, so Premium members get no ads, and YouTube usually lets
  // its own page start playing on its own. KeyTimer plays and pauses the
  // video with chrome.scripting, which needs access to youtube.com. That
  // access is optional and only asked for when someone picks the YouTube
  // option, so nobody else sees a permission prompt.
  var YT_ORIGINS = { origins: ["https://www.youtube.com/*"] };

  function yt_tab() {
    try {
      return JSON.parse(localStorage.getItem(YT_TAB_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function set_yt_tab(t) {
    try {
      if (t) localStorage.setItem(YT_TAB_KEY, JSON.stringify(t));
      else localStorage.removeItem(YT_TAB_KEY);
    } catch (e) {}
  }

  function watch_url() {
    return "https://www.youtube.com/watch?v=" + encodeURIComponent(settings.youtube_id);
  }

  // Whether KeyTimer may reach youtube.com: null until known, then true/false
  var yt_access = null;
  var yt_asked = false; // asked on a click this session, so don't keep asking
  var yt_requesting = false; // Chrome's prompt is showing

  function refresh_youtube_access() {
    if (!has_tabs() || !chrome.permissions) return;
    chrome.permissions.contains(YT_ORIGINS, function (has) {
      yt_access = !!has;
      show_allow_button();
    });
  }

  function show_allow_button() {
    var b = doc().getElementById("music_youtube_allow");
    if (b) b.style.display = has_tabs() && yt_access === false ? "" : "none";
  }

  if (has_tabs() && chrome.permissions && chrome.permissions.onAdded) {
    chrome.permissions.onAdded.addListener(refresh_youtube_access);
    chrome.permissions.onRemoved.addListener(refresh_youtube_access);
  }

  // Chrome only shows the permission prompt when the request is made right
  // inside a click or key press, so this must be called directly from one
  // (no waiting on other calls first). If access is already granted, Chrome
  // answers yes without a prompt.
  function ask_youtube_access(done) {
    if (!has_tabs() || !chrome.permissions) return done && done(true);
    yt_asked = true;
    yt_requesting = true;
    try {
      chrome.permissions.request(YT_ORIGINS, function (granted) {
        void chrome.runtime.lastError;
        yt_requesting = false;
        yt_access = !!granted;
        // The timer may have started while the prompt was up
        if (granted && yt_state === "playing") chrome_open();
        show_allow_button();
        if (granted) yt_status("");
        else yt_status("KeyTimer needs access to youtube.com to play and pause the video with your timer.");
        if (done) done(!!granted);
      });
    } catch (e) {
      yt_requesting = false;
      if (done) done(false);
    }
  }

  function youtube_wanted() {
    return settings.enabled && settings.source === "youtube" && !!settings.youtube_id;
  }

  // Shows a short message on the timer screen, using the timer's toast
  function timer_note(text, seconds) {
    var toast = doc().getElementById("toast");
    if (!toast) return;
    // Keep the toast's own message to put back, even if notes overlap
    if (toast.__keytimerOriginal === undefined) toast.__keytimerOriginal = toast.textContent;
    clearTimeout(toast.__keytimerNoteTimer);
    toast.textContent = text;
    toast.style.display = "block";
    toast.style.opacity = "1";
    toast.__keytimerNoteTimer = setTimeout(function () {
      toast.style.opacity = "0";
      toast.__keytimerNoteTimer = setTimeout(function () {
        toast.style.display = "none";
        toast.textContent = toast.__keytimerOriginal;
      }, 1000);
    }, (seconds || 5) * 1000);
  }

  // Runs inside the YouTube tab. Waits for the video, then plays, pauses or
  // sets the volume. Returns a short result for KeyTimer.
  function yt_in_page(cmd, value) {
    function find() {
      return document.querySelector("#movie_player video") || document.querySelector("video");
    }
    return new Promise(function (resolve) {
      var tries = 0;
      (function wait() {
        var v = find();
        if (!v) {
          if (++tries > 40) return resolve("no-video");
          return setTimeout(wait, 250);
        }
        v.loop = true; // keep playing the same video, don't jump to the next one
        if (cmd === "volume") {
          v.volume = Math.max(0, Math.min(1, Number(value) / 100 || 0));
          return resolve("ok");
        }
        if (cmd === "pause") {
          v.pause();
          return resolve("ok");
        }
        var p = v.play();
        if (p && p.then) p.then(function () { resolve("ok"); }, function () { resolve("blocked"); });
        else resolve("ok");
      })();
    });
  }

  // A tab that was just opened may not be on youtube.com yet, so retry for a
  // while. A newer play or pause replaces an older one that's still retrying.
  var latest_play_pause = null;

  function chrome_send(cmd, value) {
    var job = { cmd: cmd, value: value === undefined ? null : value, tries: 0 };
    if (cmd !== "volume") latest_play_pause = job;
    run_job(job);
  }

  function run_job(job) {
    var t = yt_tab();
    if (!t || !chrome.scripting) return;
    if (job.cmd !== "volume" && job !== latest_play_pause) return;
    chrome.scripting.executeScript(
      { target: { tabId: t.id }, func: yt_in_page, args: [job.cmd, job.value] },
      function (results) {
        if (chrome.runtime.lastError) {
          // Still loading (or closed): try again for up to about 15 seconds
          if (++job.tries < 30) setTimeout(function () { run_job(job); }, 500);
          return;
        }
        var r = results && results[0] && results[0].result;
        if (r === "blocked") yt_status("Chrome wants a click on the YouTube tab before it plays sound.");
        else if (r === "ok" && job.cmd === "play") yt_status("");
      },
    );
  }

  function chrome_open() {
    chrome.permissions.contains(YT_ORIGINS, function (has) {
      yt_access = !!has;
      show_allow_button();
      if (!has) {
        if (yt_requesting) return; // the prompt is up; opening follows a yes
        yt_status("KeyTimer needs access to youtube.com. Press Allow YouTube access.");
        timer_note("YouTube music needs your OK first: open Settings, Focus music, Allow YouTube access.");
        return;
      }
      var create = function () {
        chrome.tabs.create({ url: watch_url(), active: true }, function (tab) {
          if (chrome.runtime.lastError || !tab) {
            timer_note("Chrome couldn't open the YouTube tab.");
            return;
          }
          set_yt_tab({ id: tab.id, video: settings.youtube_id });
          chrome_send("volume", settings.volume);
          chrome_send(yt_state === "playing" ? "play" : "pause");
        });
      };
      var t = yt_tab();
      if (!t) return create();
      chrome.tabs.get(t.id, function (tab) {
        if (chrome.runtime.lastError || !tab) return create();
        if (t.video !== settings.youtube_id) {
          chrome.tabs.update(t.id, { url: watch_url() });
          set_yt_tab({ id: t.id, video: settings.youtube_id });
        }
        chrome_send("volume", settings.volume);
        chrome_send(yt_state === "playing" ? "play" : "pause");
      });
    });
  }

  function chrome_close() {
    var t = yt_tab();
    set_yt_tab(null);
    if (t) chrome.tabs.remove(t.id, function () { void chrome.runtime.lastError; });
  }

  // -- Both apps --
  function yt_command(cmd, value) {
    var api = electron_api();
    if (api) api.musicYoutube(cmd, value);
    else if (has_tabs()) chrome_send(cmd, value);
  }

  // Timer started from stopped: open the player (or reuse it) and play
  function yt_start() {
    var api = electron_api();
    if (api) api.musicYoutube("start", { id: settings.youtube_id, volume: settings.volume });
    else if (has_tabs()) chrome_open();
    else yt_status("The YouTube option needs the Mac app or the Chrome extension.");
  }

  function yt_close() {
    yt_state = "stopped";
    var api = electron_api();
    if (api) api.musicYoutube("close");
    else if (has_tabs()) chrome_close();
  }

  function yt_play() {
    if (!settings.youtube_id || yt_state === "playing") return;
    var was = yt_state;
    yt_state = "playing";
    if (was === "stopped") yt_start();
    else yt_command("play");
  }

  function yt_pause() {
    if (yt_state !== "playing") return;
    yt_state = "paused";
    yt_command("pause");
  }

  function yt_stop() {
    if (yt_state === "stopped") return;
    yt_state = "stopped";
    yt_command("pause");
  }

  // ---- Main loop ------------------------------------------------------------
  function settings_showing() {
    return typeof config_is_showing === "undefined" || !!config_is_showing;
  }

  function sync() {
    listen_for_input(doc());
    // A preview belongs to Settings: leaving Settings ends it, and the timer's
    // own music (the picked track) carries on and follows play and pause
    if (preview && !settings_showing()) stop_preview();
    var state = settings.enabled ? timer_state() : "stopped";
    var builtin = settings.source === "builtin";
    var youtube = settings.source === "youtube" && !!settings.youtube_id;

    if (builtin && state === "running") builtin_play();
    else if (builtin && state === "paused") builtin_pause();
    else builtin_stop(2);

    if (youtube && state === "running") yt_play();
    else if (youtube && state === "paused") yt_pause();
    else yt_stop();

    builtin_tick();
  }

  // Browsers only let audio start after the person clicks or types on the
  // page, so retry on the first interaction.
  function unlock() {
    // Someone who picked YouTube before KeyTimer asked for youtube.com access
    // (or on another device) gets asked on their next click, such as Start
    if (yt_access === false && !yt_asked && youtube_wanted()) ask_youtube_access();
    if (ctx && ctx.state === "suspended" && builtin_state === "playing") ctx.resume();
    if (current && current.el && builtin_state === "playing") current.el.play().catch(function () {});
  }

  // ---- Settings UI ------------------------------------------------------------
  // The track list: "Shuffle all" plus each track, one picked at a time, each
  // with a button to hear a short preview.
  function render_tracks() {
    var d = doc();
    var list = d.getElementById("music_tracks");
    if (!list) return;
    var items = [[SHUFFLE, "Shuffle all"]].concat(TRACK_NAMES);
    if (!list.children.length) {
      items.forEach(function (it) {
        var row = d.createElement("div");
        row.className = "music-track";
        var pick = d.createElement("button");
        pick.type = "button";
        pick.className = "music-track-pick";
        pick.setAttribute("role", "radio");
        pick.setAttribute("data-track", it[0]);
        pick.textContent = it[1];
        pick.addEventListener("click", function () {
          settings.track = it[0];
          save_settings();
          render_tracks();
          switch_now();
        });
        row.appendChild(pick);
        if (it[0] !== SHUFFLE) {
          var hear = d.createElement("button");
          hear.type = "button";
          hear.className = "music-track-preview";
          hear.setAttribute("data-track", it[0]);
          hear.addEventListener("click", function () {
            play_preview(it[0]);
          });
          row.appendChild(hear);
        }
        list.appendChild(row);
      });
    }
    Array.prototype.forEach.call(list.querySelectorAll(".music-track-pick"), function (b) {
      var on = b.getAttribute("data-track") === settings.track;
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    Array.prototype.forEach.call(list.querySelectorAll(".music-track-preview"), function (b) {
      var t = b.getAttribute("data-track");
      var playing = !!preview && preview.track === t;
      var name = (TRACK_NAMES.filter(function (n) { return n[0] === t; })[0] || [t, t])[1];
      b.textContent = playing ? "\u25A0" : "\u25B6";
      b.setAttribute("aria-label", (playing ? "Stop preview of " : "Preview ") + name);
      b.title = playing ? "Stop preview" : "Preview";
    });
  }

  function hookup_settings() {
    var d = doc();
    var enabled = d.getElementById("music_enabled");
    var source = d.getElementById("music_source");
    var link = d.getElementById("music_youtube_link");
    var status = d.getElementById("music_youtube_status");
    var volume = d.getElementById("music_volume");
    var yt_row = d.getElementById("music-youtube-row");
    var tracks_row = d.getElementById("music-tracks-row");
    var allow = d.getElementById("music_youtube_allow");
    if (allow) {
      allow.addEventListener("click", function () {
        ask_youtube_access(function (ok) {
          if (ok) sync();
        });
      });
    }
    refresh_youtube_access();
    if (!enabled || !source || !link || !volume) return;

    enabled.checked = settings.enabled;
    source.value = settings.source;
    link.value = settings.youtube_id ? "https://www.youtube.com/watch?v=" + settings.youtube_id : "";
    volume.value = settings.volume;

    function show_rows() {
      if (yt_row) yt_row.style.display = source.value === "youtube" ? "flex" : "none";
      if (tracks_row) tracks_row.style.display = source.value === "builtin" ? "flex" : "none";
      if (source.value !== "builtin") stop_preview();
    }
    show_rows();
    render_tracks();

    enabled.addEventListener("change", function () {
      settings.enabled = enabled.checked;
      save_settings();
      if (!settings.enabled) yt_close();
      else if (settings.source === "youtube" && settings.youtube_id) ask_youtube_access();
      unlock();
      sync();
    });
    source.addEventListener("change", function () {
      settings.source = source.value;
      save_settings();
      if (settings.source !== "youtube") yt_close();
      else if (settings.enabled) ask_youtube_access();
      show_rows();
      sync();
    });
    link.addEventListener("change", function () {
      var id = parse_youtube_id(link.value);
      if (link.value.trim() && !id) {
        if (status) status.textContent = "That doesn't look like a YouTube video link.";
        return;
      }
      if (status) status.textContent = "";
      var changed = id !== settings.youtube_id;
      settings.youtube_id = id;
      if (id) link.value = "https://www.youtube.com/watch?v=" + id;
      save_settings();
      if (!id) {
        yt_close();
      } else {
        if (settings.enabled && settings.source === "youtube") ask_youtube_access();
        // Load the new video on the next check if music is already playing
        if (changed && yt_state !== "stopped") yt_state = "stopped";
      }
      sync();
    });
    volume.addEventListener("input", function () {
      set_volume(parseInt(volume.value, 10) || 0);
    });
    volume.addEventListener("change", save_settings);
  }

  // The M key: turns focus music on or off without opening Settings
  function toggle_enabled() {
    settings.enabled = !settings.enabled;
    save_settings();
    var box = doc().getElementById("music_enabled");
    if (box) box.checked = settings.enabled;
    if (!settings.enabled) {
      stop_preview();
      yt_close();
    } else {
      if (youtube_wanted()) ask_youtube_access(); // a key press counts, so Chrome can ask here
      unlock();
    }
    sync();
    timer_note(settings.enabled ? "Focus music on" : "Focus music off", 1.5);
  }

  // Exposed for main.js's shortcuts, for tests, and for the console
  window.keytimerMusic = {
    toggle: toggle_enabled,
    parse_youtube_id: parse_youtube_id,
    tracks: TRACKS,
    settings: function () {
      return settings;
    },
  };

  window.addEventListener("load", function () {
    hookup_settings();
    setInterval(sync, 500);
    listen_for_input(document);
  });

  // Clicks and key presses unlock audio (and can ask for youtube.com access).
  // The timer can move into Chrome's floating window, which is a separate
  // document, so listen there too.
  function listen_for_input(d) {
    if (!d || d.__keytimerMusicInput) return;
    d.__keytimerMusicInput = true;
    // Closing or hiding the window ends a preview too
    d.addEventListener("visibilitychange", function () {
      if (d.visibilityState === "hidden") stop_preview();
    });
    var w = d.defaultView;
    if (w) w.addEventListener("pagehide", stop_preview);
    ["pointerdown", "keydown"].forEach(function (type) {
      d.addEventListener(type, unlock, true);
    });
  }
})();
