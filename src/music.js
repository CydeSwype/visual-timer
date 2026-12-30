// Focus music: optional background music that plays while the timer runs.
//
// Off by default. When it's on, music starts when the timer runs, fades out
// when it's paused, and stops when the timer finishes or is reset.
//
// Two sources:
// - KeyTimer tracks: six loops bundled with the app (src/music), shuffled,
//   each looping a few times before crossfading into the next. Works offline.
// - A YouTube video the user pastes. YouTube's API rules don't allow
//   audio-only or background playback, so the video plays in a small visible
//   player (at least 200x200). Ads may play for people without YouTube Premium.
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

  function next_track() {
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

  function set_volume(v) {
    settings.volume = v;
    if (master && ctx && builtin_state === "playing") {
      master.gain.setTargetAtTime(v / 100, ctx.currentTime, 0.05);
    }
    if (current && current.el && builtin_state === "playing") current.el.volume = v / 100;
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
  // its own: a browser tab in the Chrome extension, a small window in the Mac
  // app. It loads a small page we host on GitHub Pages and plays and pauses
  // with the timer.
  var YT_PAGE = "https://cydeswype.github.io/visual-timer/youtube-player.html";
  var YT_PAGE_ORIGIN = "https://cydeswype.github.io";
  var YT_TAB_KEY = "focus_music_yt_tab";

  var yt_state = "stopped"; // what the timer wants: "playing", "paused" or "stopped"

  function yt_status(text) {
    var el = doc().getElementById("music_youtube_status");
    if (el) el.textContent = text || "";
  }

  function yt_error_text(code) {
    code = Number(code);
    if (code === 101 || code === 150) return "This video's owner doesn't allow it to play in other apps.";
    if (code === 100) return "That video isn't available.";
    return "YouTube couldn't play that link.";
  }

  function electron_api() {
    return window.electronAPI && window.electronAPI.musicYoutube ? window.electronAPI : null;
  }

  function has_tabs() {
    return typeof chrome !== "undefined" && chrome.tabs && chrome.runtime && chrome.runtime.id;
  }

  // -- Chrome extension: one reused tab, controlled over a runtime port --
  var yt_port = null;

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

  function tab_url() {
    return YT_PAGE + "?v=" + encodeURIComponent(settings.youtube_id) + "&ext=" + encodeURIComponent(chrome.runtime.id);
  }

  function chrome_send(cmd, value) {
    if (yt_port) {
      try {
        yt_port.postMessage({ cmd: cmd, value: value });
      } catch (e) {
        yt_port = null;
      }
    }
  }

  function chrome_open() {
    var t = yt_tab();
    var create = function () {
      chrome.tabs.create({ url: tab_url(), active: true }, function (tab) {
        if (tab) set_yt_tab({ id: tab.id, video: settings.youtube_id });
      });
    };
    if (!t) return create();
    chrome.tabs.get(t.id, function (tab) {
      if (chrome.runtime.lastError || !tab) return create();
      if (t.video !== settings.youtube_id) {
        chrome.tabs.update(t.id, { url: tab_url() });
        set_yt_tab({ id: t.id, video: settings.youtube_id });
      } else {
        chrome_send("play");
      }
    });
  }

  function chrome_close() {
    var t = yt_tab();
    set_yt_tab(null);
    yt_port = null;
    if (t) chrome.tabs.remove(t.id, function () { void chrome.runtime.lastError; });
  }

  if (has_tabs() && chrome.runtime.onConnectExternal) {
    chrome.runtime.onConnectExternal.addListener(function (port) {
      var origin = port.sender && (port.sender.origin || port.sender.url || "");
      if (port.name !== "keytimer-yt" || origin.indexOf(YT_PAGE_ORIGIN) !== 0) return;
      yt_port = port;
      port.onMessage.addListener(function (m) {
        if (!m || typeof m !== "object") return;
        if (m.state === "ready") {
          yt_status("");
          chrome_send("volume", settings.volume);
          chrome_send(yt_state === "playing" ? "play" : "pause");
        } else if (m.state === "error") {
          yt_status(yt_error_text(m.code));
        }
      });
      port.onDisconnect.addListener(function () {
        if (yt_port === port) yt_port = null;
      });
    });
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
  function sync() {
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
    if (ctx && ctx.state === "suspended" && builtin_state === "playing") ctx.resume();
    if (current && current.el && builtin_state === "playing") current.el.play().catch(function () {});
  }

  // ---- Settings UI ------------------------------------------------------------
  function hookup_settings() {
    var d = doc();
    var enabled = d.getElementById("music_enabled");
    var source = d.getElementById("music_source");
    var link = d.getElementById("music_youtube_link");
    var status = d.getElementById("music_youtube_status");
    var volume = d.getElementById("music_volume");
    var yt_row = d.getElementById("music-youtube-row");
    if (!enabled || !source || !link || !volume) return;

    enabled.checked = settings.enabled;
    source.value = settings.source;
    link.value = settings.youtube_id ? "https://www.youtube.com/watch?v=" + settings.youtube_id : "";
    volume.value = settings.volume;

    function show_rows() {
      if (yt_row) yt_row.style.display = source.value === "youtube" ? "flex" : "none";
    }
    show_rows();

    enabled.addEventListener("change", function () {
      settings.enabled = enabled.checked;
      save_settings();
      if (!settings.enabled) yt_close();
      unlock();
      sync();
    });
    source.addEventListener("change", function () {
      settings.source = source.value;
      save_settings();
      if (settings.source !== "youtube") yt_close();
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
      if (!id) yt_close();
      // Load the new video on the next check if music is already playing
      else if (changed && yt_state !== "stopped") yt_state = "stopped";
      sync();
    });
    volume.addEventListener("input", function () {
      set_volume(parseInt(volume.value, 10) || 0);
    });
    volume.addEventListener("change", save_settings);
  }

  // Exposed for tests and for anyone poking around in the console
  window.keytimerMusic = {
    parse_youtube_id: parse_youtube_id,
    tracks: TRACKS,
    settings: function () {
      return settings;
    },
  };

  window.addEventListener("load", function () {
    hookup_settings();
    setInterval(sync, 500);
    ["pointerdown", "keydown"].forEach(function (type) {
      document.addEventListener(type, unlock, true);
    });
  });
})();
