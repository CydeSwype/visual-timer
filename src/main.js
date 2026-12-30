var start_timer_seconds = 120;
var current_timer;

var timer_complete_interval;
var interval;
var timer_deadline_ms = null;

// --- Floating window support (Chrome extension "float on top") ---
// While the timer floats in a Document Picture-in-Picture window, its elements
// live in that window's document, so lookups and window sizing go through these
// helpers. Outside the floating mode they return the normal document/window.
function ui_doc() {
  var f = window.keytimerFloat;
  return (f && f.doc) || document;
}

function ui_win() {
  var f = window.keytimerFloat;
  return (f && f.win) || window;
}

function ui_resize_to(width, height) {
  try {
    ui_win().resizeTo(width, height);
  } catch (e) {
    // Some windows (e.g. the floating window without a user gesture) refuse resizes
  }
}

function ui_move_to(x, y) {
  // The floating window can't be moved by script, so only move the normal window
  if (window.keytimerFloat && window.keytimerFloat.win) return;
  try {
    window.moveTo(x, y);
  } catch (e) {}
}

// Timers are scheduled on whichever window is visible (the floating window when
// floating), because Chrome throttles timers on hidden pages.
function timer_set_interval(fn, ms) {
  var w = ui_win();
  return { w: w, id: w.setInterval(fn, ms), fn: fn, ms: ms };
}

function timer_clear_interval(handle) {
  if (!handle) return;
  try {
    handle.w.clearInterval(handle.id);
  } catch (e) {
    // The window that owned the interval may already be closed
  }
}

// Called by float.js when the timer moves into or out of the floating window
function reschedule_timers() {
  if (interval) {
    timer_clear_interval(interval);
    interval = timer_set_interval(interval.fn, interval.ms);
  }
  if (timer_complete_interval) {
    timer_clear_interval(timer_complete_interval);
    timer_complete_interval = timer_set_interval(
      timer_complete_interval.fn,
      timer_complete_interval.ms,
    );
  }
}
var timer_paused;
var timer_is_complete = 0;
var input_minutes = "";
var timer_complete_count = 0;
var overtime_seconds = 0;

var default_background_color = "";
var default_foreground_color = "rgb(0,0,0)";
var alt_background_color = "rgb(255, 0, 0)";
var alt_foreground_color = "rgb(100, 100, 100)";

// --- Gamification variables and logic ---
var points_today = 0;
var daily_points_threshold = 100;
var points_interval = null;
var points_timeout = null;
var points_award_remaining_ms = 60000;
var points_last_award_time = null;
var is_task_timer_running = false;
var show_scoring = true;
var show_hover_controls = false;

// Dates for points and streaks use the user's local calendar day (YYYY-MM-DD),
// so evening work isn't counted toward the next day as it was with UTC dates.
function local_date_string(date) {
  const d = date || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function get_today_date_string() {
  return local_date_string(new Date());
}

// For testing purposes - allows simulating different dates
function get_test_date_string(date) {
  if (date) {
    return local_date_string(date);
  }
  return get_today_date_string();
}

// Test function to verify midnight reset logic
function test_midnight_reset() {
  console.log('=== Testing Midnight Reset Logic ===');

  // Save current state
  const original_points = points_today;
  const original_last_award_time = points_last_award_time;

  // Simulate having points from yesterday
  points_today = 50;
  points_last_award_time = new Date(Date.now() - 24 * 60 * 60 * 1000).getTime(); // Yesterday

  console.log('Before reset - points_today:', points_today);
  console.log('Before reset - last_award_time:', new Date(points_last_award_time));

  // Call award_point which should detect date change and reset
  award_point();

  console.log('After reset - points_today:', points_today);
  console.log('After reset - last_award_time:', new Date(points_last_award_time));

  // Restore original state
  points_today = original_points;
  points_last_award_time = original_last_award_time;

  console.log('=== Test Complete ===');
}

function save_gamification_data() {
  const today = get_today_date_string();
  let data = JSON.parse(localStorage.getItem('gamification_data') || '{}');
  if (!data.daily_points) data.daily_points = {};
  data.daily_points[today] = points_today;
  data.daily_points_threshold = daily_points_threshold;
  localStorage.setItem('gamification_data', JSON.stringify(data));
}

function restore_gamification_data() {
  const today = get_today_date_string();
  let data = JSON.parse(localStorage.getItem('gamification_data') || '{}');
  // If the last stored date is not today, reset points_today
  if (!data.daily_points) data.daily_points = {};
  if (!data.daily_points[today]) {
    points_today = 0;
    data.daily_points[today] = 0;
    localStorage.setItem('gamification_data', JSON.stringify(data));
  } else {
    points_today = data.daily_points[today];
  }
  daily_points_threshold = data.daily_points_threshold || 100;
  update_gamification_panel();
  schedule_midnight_points_reset();
}

// Schedule a timer to reset points_today at the next local midnight
function schedule_midnight_points_reset() {
  if (window._midnight_points_reset_timeout) {
    clearTimeout(window._midnight_points_reset_timeout);
  }
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const msUntilMidnight = nextMidnight - now;

  console.log(`Scheduling midnight reset in ${Math.round(msUntilMidnight / 1000 / 60)} minutes`);

  window._midnight_points_reset_timeout = setTimeout(() => {
    console.log('Midnight reached - resetting points for new day');
    reset_points_for_new_day();
    schedule_midnight_points_reset(); // Schedule again for the next day
  }, msUntilMidnight + 1000); // Add 1s buffer
}

function reset_points_for_new_day() {
  console.log(`Resetting points for new day. Previous points: ${points_today}`);
  points_today = 0;
  save_gamification_data();
  update_gamification_panel();
  console.log('Points reset complete');
}

function calculate_streak() {
  let data = JSON.parse(localStorage.getItem('gamification_data') || '{}');
  let daily_points = data.daily_points || {};
  let streak = 0;
  let d = new Date();
  let today_str = local_date_string(d);
  // If today hasn't reached the threshold, start from yesterday
  if ((daily_points[today_str] || 0) < daily_points_threshold) {
    d.setDate(d.getDate() - 1);
  }
  for (let i = 0; i < 365; i++) {
    let ds = local_date_string(d);
    if ((daily_points[ds] || 0) >= daily_points_threshold) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function update_gamification_panel() {
  const points_display = ui_doc().getElementById('points-display');
  const streak_display = ui_doc().getElementById('streak-display');
  const gamification_panel = ui_doc().getElementById('gamification-panel');
  if (typeof show_scoring === 'undefined') show_scoring = true;
  if (gamification_panel) {
    gamification_panel.style.display = show_scoring ? 'block' : 'none';
  }
  if (!show_scoring) return;
  if (points_display) {
    points_display.textContent = `Today ${points_today} pts`;
    // A small dot shows while a task timer is earning points
    points_display.classList.toggle(
      'earning',
      is_task_timer_running && !timer_paused && timer_is_complete === 0,
    );
  }
  if (streak_display) {
    streak_display.textContent = `${calculate_streak()}-day streak`;
  }
}

function update_hover_controls() {
  const hover_controls = ui_doc().getElementById('hover-controls');
  if (hover_controls) {
    if (show_hover_controls) {
      hover_controls.classList.add('enabled');
    } else {
      hover_controls.classList.remove('enabled');
    }
  }
  // Keep room for the buttons so they never cover the task label
  const timer_el = ui_doc().getElementById('timer');
  if (timer_el) timer_el.classList.toggle('controls-on', !!show_hover_controls);
}

function award_point() {
  console.log('award_point called', { is_task_timer_running, timer_paused, timer_is_complete });

  // Check if the date has changed since we last awarded a point
  const current_date = get_today_date_string();
  if (points_last_award_time) {
    const last_award_date = local_date_string(new Date(points_last_award_time));
    if (current_date !== last_award_date) {
      // Date has changed, reset points for new day
      console.log(`Date changed from ${last_award_date} to ${current_date}, resetting points`);
      reset_points_for_new_day();
    }
  }

  if (is_task_timer_running && !timer_paused && timer_is_complete === 0) {
    points_today++;
    save_gamification_data();
    update_gamification_panel();
    console.log('Point awarded. points_today:', points_today);
    points_last_award_time = Date.now();
    points_award_remaining_ms = 60000;
  }
}

function start_points_tracking() {
  if (points_interval || points_timeout) return; // Only start if not already running
  console.log('start_points_tracking called');

  // Check if the date has changed since we last tracked points
  const current_date = get_today_date_string();
  if (points_last_award_time) {
    const last_award_date = local_date_string(new Date(points_last_award_time));
    if (current_date !== last_award_date) {
      // Date has changed, reset points for new day
      console.log(`Date changed from ${last_award_date} to ${current_date}, resetting points in start_points_tracking`);
      reset_points_for_new_day();
    }
  }

  // If resuming, use the remaining ms, otherwise start fresh
  if (points_award_remaining_ms < 60000) {
    points_timeout = setTimeout(function () {
      award_point();
      points_timeout = null;
      points_interval = setInterval(award_point, 60000);
    }, points_award_remaining_ms);
  } else {
    points_last_award_time = Date.now();
    points_interval = setInterval(award_point, 60000);
  }
}

function stop_points_tracking() {
  if (points_interval) {
    clearInterval(points_interval);
    points_interval = null;
    console.log('stop_points_tracking called (interval)');
  }
  if (points_timeout) {
    clearTimeout(points_timeout);
    points_timeout = null;
    console.log('stop_points_tracking called (timeout)');
  }
  // Calculate remaining ms until next point
  if (points_last_award_time) {
    var elapsed = Date.now() - points_last_award_time;
    points_award_remaining_ms = Math.max(60000 - elapsed, 1);
  } else {
    points_award_remaining_ms = 60000;
  }
}

function toggle_colors(target, prop, color1, color2) {
  current_val = ui_doc().querySelector(target).style[prop];

  if (current_val != color1) {
    ui_doc().querySelector(target).style[prop] = color1;
  } else {
    ui_doc().querySelector(target).style[prop] = color2;
  }
}

// Near the end the fill and bar glow: the last minute, or the last quarter
// of timers shorter than four minutes
var LATE_SECONDS = 60;
var LATE_FRACTION_SHORT = 0.25;

function update_fill() {
  var percent = 1 - current_timer / start_timer_seconds;
  // Full-window fill grows from the left as time passes
  ui_doc().querySelector("#fill").style["width"] = percent * 100 + "%";
  if (percent == 1) {
    ui_doc().querySelector("#fill").style["display"] = "none";
  } else {
    ui_doc().querySelector("#fill").style["display"] = "block";
  }
  // Bar mode: the bar shows the time left, so it drains
  var remaining = Math.max(0, Math.min(1, current_timer / start_timer_seconds));
  var bar_fill = ui_doc().getElementById("bar-fill");
  if (bar_fill) bar_fill.style.width = remaining * 100 + "%";
  var timer_el = ui_doc().getElementById("timer");
  if (timer_el) {
    timer_el.classList.toggle(
      "late",
      timer_is_complete !== 1 &&
        current_timer > 0 &&
        current_timer <= Math.min(LATE_SECONDS, start_timer_seconds * LATE_FRACTION_SHORT),
    );
    timer_el.classList.toggle("done", timer_is_complete === 1);
  }
}

var repeat_alarm = false;
var REPEAT_ALARM_EVERY_SECONDS = 5;
var REPEAT_ALARM_SECONDS = 60;

function play_alarm_sound() {
  if (!play_audio_on_complete) return;
  var audio;
  if (custom_audio_file) {
    // Use custom audio file if available
    audio = new Audio(custom_audio_file);
  } else {
    // Fall back to default ding.mp3
    audio = new Audio("ding.mp3");
  }
  audio.volume = 1;
  var played = audio.play();
  if (played && played.catch) played.catch(function () {});
}

function timer_complete() {
  timer_clear_interval(interval);
  interval = null;
  timer_is_complete = 1;
  overtime_seconds = 0;
  stop_points_tracking();
  is_task_timer_running = false;

  play_alarm_sound();
  onboarding_on_timer_complete();

  // Time's up: the window turns amber and gently glows (see styles.css)
  ui_doc().getElementById("timer").classList.add("done");

  timer_complete_interval = timer_set_interval(function () {
    // Increment overtime counter
    overtime_seconds++;

    // Optional repeating alarm: ring again every few seconds for the first minute
    if (
      repeat_alarm &&
      overtime_seconds <= REPEAT_ALARM_SECONDS &&
      overtime_seconds % REPEAT_ALARM_EVERY_SECONDS === 0
    ) {
      play_alarm_sound();
    }

    // Update timer display with negative time
    update_timer(-overtime_seconds);

    if (timer_complete_count % 2 == 0) {
      document.title = "-----";
    } else {
      document.title = "DONE!";
    }
    timer_complete_count++;
  }, 1000);
}

function str_pad_left(string, pad, length) {
  return (new Array(length + 1).join(pad) + string).slice(-length);
}

function format_time(seconds) {
  var is_negative = seconds < 0;
  var abs_seconds = Math.abs(seconds);
  var minutes = Math.floor(abs_seconds / 60);
  var seconds_remaining = abs_seconds % 60;
  var prefix = is_negative ? "-" : "";

  if (minutes > 99) {
    var final_time =
      prefix +
      str_pad_left(minutes, "0", 3) +
      ":" +
      str_pad_left(seconds_remaining, "0", 2);
  } else {
    var final_time =
      prefix +
      str_pad_left(minutes, "0", 2) +
      ":" +
      str_pad_left(seconds_remaining, "0", 2);
  }
  return final_time;
}

function fitTextToContainer(elementId, minFontSize = 9) {
  const el = ui_doc().getElementById(elementId);
  if (!el) return;

  // Start from the largest size the window allows, then shrink until the text
  // fits inside the description area (which is a fixed share of the window).
  let fontSize = Math.max(
    minFontSize,
    Math.floor(Math.min(ui_win().innerHeight * 0.1, ui_win().innerWidth * 0.08))
  );
  el.style.fontSize = fontSize + "px";

  while (
    (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) &&
    fontSize > minFontSize
  ) {
    fontSize -= 1;
    el.style.fontSize = fontSize + "px";
  }
}

function set_timer(minutes, description) {
  start_timer_seconds = minutes * 60;
  current_timer = start_timer_seconds;
  overtime_seconds = 0;

  // Only save config if this is not a task timer (i.e., it's a manual timer)
  // For task timers, we don't want to overwrite the default timer length
  if (!description) {
    save_config();
  }

  // if timer/task description is set, then config the display and start points tracking
  if (description) {
    console.log("setting description", description);
    timer_description_text = description;

    // Dynamically fit font size to container
    ui_doc().getElementById("timer-description").innerText = timer_description_text;
    fitTextToContainer("timer-description");
  } else {
    // this is not a task timer, so stop points tracking and reset the timer
    task_description = "";
    timer_description_text = "";
    stop_points_tracking();
    is_task_timer_running = false;
  }

  ui_doc().getElementById("timer-description").innerText = timer_description_text;

  start_timer();
  timer_is_complete = 0;
}

function reset_and_restart_timer() {
  reset_timer();
  start_timer();
}

function reset_timer() {
  timer_clear_interval(timer_complete_interval);
  timer_complete_interval = null;
  timer_clear_interval(interval);
  interval = null;

  ui_doc().getElementById("timer").classList.remove("done", "late");

  current_timer = start_timer_seconds;
  overtime_seconds = 0;
  timer_is_complete = 0;
  update_timer(current_timer);
}

// Typed timer input can be minutes ("25"), hours and minutes with a colon
// ("1:30") or with an h ("3h23"). Returns total minutes, capped at 999.
var MAX_TIMER_MINUTES = 999;

function parse_timer_input(text) {
  text = String(text || "").trim().toLowerCase();
  var sep = text.indexOf(":") !== -1 ? ":" : text.indexOf("h") !== -1 ? "h" : null;
  var minutes;
  if (sep) {
    var parts = text.split(sep);
    var hours = parseFloat(parts[0]) || 0;
    var mins = parseFloat((parts[1] || "").replace("m", "")) || 0;
    minutes = hours * 60 + mins;
  } else {
    minutes = parseFloat(text) || 0;
  }
  return Math.min(minutes, MAX_TIMER_MINUTES);
}

function describe_timer_input(text) {
  var total = parse_timer_input(text);
  var has_hours = /[:h]/i.test(String(text));
  if (!has_hours) return text + " mins";
  var h = Math.floor(total / 60);
  var m = Math.round(total - h * 60);
  return text + " = " + h + "h " + m + "m";
}

function show_input_minutes() {
  ui_doc().querySelector("#input-minutes").textContent = describe_timer_input(input_minutes);
  ui_doc().querySelector("#input-minutes").style.display = "flex";
}

function open_config() {
  hide_hint();
  // store the window size and location so we can restore it after the user is done with the config view
  save_current_window_size();

  // resize the window to fit all content
  var width = 430;
  var height = 700;
  ui_resize_to(width, height);

  // show the config div
  ui_doc().querySelector("#config").style.display = "block";

  config_is_showing = 1;
}

function close_config() {
  // save the config data
  save_config();

  // hide the config div
  ui_doc().querySelector("#config").style.display = "none";

  // retrieve the stored, previous window size an x/y and restore the window to this size
  ui_resize_to(window_width, window_height);
  ui_move_to(window_x, window_y);

  config_is_showing = 0;
}

function save_current_window_size() {
  var w = ui_win();
  window_height = w.outerHeight;
  window_width = w.outerWidth;
  window_x = w.screenLeft;
  window_y = w.screenTop;
}

function open_task() {
  hide_hint();
  // store the window size and location so we can restore it after the user is done with the config view
  save_current_window_size();

  // resize the window to fit all content
  var width = 500;
  var height = 600;
  ui_resize_to(width, height);

  // show the config div
  ui_doc().querySelector("#task-list").style.display = "block";

  // select the add task field
  ui_doc().getElementById("new_task_input").focus();

  task_is_showing = 1;
}

function close_task() {
  // save the config data
  save_config();

  // hide the config div
  ui_doc().querySelector("#task-list").style.display = "none";

  // retrieve the stored, previous window size an x/y and restore the window to this size
  ui_resize_to(window_width, window_height);
  ui_move_to(window_x, window_y);

  task_is_showing = 0;
}

function catch_onkeydown(e) {
  if (e.key == "Escape") {
    if (config_is_showing) {
      close_config();
    }
    if (task_is_showing) {
      close_task();
    }
    // Exit timer input mode if currently entering minutes
    if (input_minutes !== "") {
      input_minutes = "";
      ui_doc().querySelector("#input-minutes").style.display = "none";
      // Restart timer since we paused it when entering input mode
      if (!timer_paused && timer_is_complete === 0) {
        start_timer();
      }
    }
  }

  // Handle backspace for timer input
  if (e.key == "Backspace" && input_minutes !== "") {
    input_minutes = input_minutes.slice(0, -1);
    if (input_minutes === "") {
      // If backspace removes the last character, exit timer input mode
      ui_doc().querySelector("#input-minutes").style.display = "none";
      // Restart timer since we paused it when entering input mode
      if (!timer_paused && timer_is_complete === 0) {
        start_timer();
      }
    } else {
      // Update the display with remaining characters
      show_input_minutes();
    }
  }
}

function catch_keypress(e) {
  // while task list is showing, ignore (most) key catching
  if (task_is_showing) {
    return true;
  }

  // while config is showing, ignore keyboard shortcuts to allow normal form input
  if (config_is_showing) {
    return true;
  }

  // reset current timer
  if (e.key == "r" || e.key == "R") {
    reset_and_restart_timer();
  }

  // pause current timer
  if (e.key == "p" || e.key == "P" || e.code === "Space") {
    if (timer_paused) {
      start_timer();
    } else {
      pause_timer();
    }
  }

  // start new timer
  if (e.key == "Enter" || e.key == "Return") {
    onboarding_on_timer_set();
    set_timer(parse_timer_input(input_minutes));
    reset_and_restart_timer();
    ui_doc().querySelector("#input-minutes").style.display = "none";
    input_minutes = "";
  }

  // set new timer
  var set_timer_keys = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  if (set_timer_keys.indexOf(e.key) != -1) {
    timer_clear_interval(interval);
    interval = null;
    input_minutes += e.key;
    show_input_minutes();
  }

  // hours separator: "1:30" or "1h30" means 1 hour 30 minutes
  if ((e.key == ":" || e.key == "h" || e.key == "H") && /^[0-9]+$/.test(input_minutes)) {
    input_minutes += e.key == ":" ? ":" : "h";
    show_input_minutes();
  }

  // set test timer
  if (e.key == "^") {
    timer_clear_interval(interval);
    interval = null;
    input_minutes += 0.1;
    show_input_minutes();
  }

  // toggle config mode
  var open_config_keys = ["?"];
  if (open_config_keys.indexOf(e.key) != -1) {
    if (config_is_showing) {
      close_config();
    } else {
      open_config();
    }
  }

  // toggle task mode
  var task_keys = ["t", "T"];
  if (task_keys.indexOf(e.key) != -1) {
    if (task_is_showing) {
      close_task();
    } else {
      open_task();
    }
  }

  // mark task complete and begin next task
  if (e.key == ">") {
    next_task();
  }

  // turn focus music on or off
  if ((e.key == "m" || e.key == "M") && window.keytimerMusic && window.keytimerMusic.toggle) {
    window.keytimerMusic.toggle();
  }

  // float the timer on top of other windows (Chrome extension)
  if ((e.key == "f" || e.key == "F") && window.keytimerFloat && window.keytimerFloat.supported) {
    window.keytimerFloat.toggle();
  }

  e.preventDefault();
}

function next_task() {
  console.log("task_description", task_description);

  // find the current task by matching the description text to the item in the task list
  // Compare attributes directly so task names with quotes or apostrophes still match
  var current_task_description = Array.prototype.find.call(
    ui_doc().querySelectorAll("#tasks .task .start"),
    function (el) {
      return el.getAttribute("description") === task_description;
    },
  );
  if (current_task_description) {
    var current_task = current_task_description.parentNode;
  }

  if (current_task) {
    console.log("current task", current_task);
    // find the next task in the list
    var next_task = current_task.nextElementSibling;
    console.log("next task", next_task);

    if (next_task) {
      // start the next task
      start_timer_from_task(next_task.querySelector(".start"));
    } else {
      // no more tasks, so take the user to the task list and display a message
      open_task();

      // show and then fade out the toast message
      var toast = ui_doc().getElementById('toast');
      toast.style.display = "block";
      toast.style.opacity = "1";
      setTimeout(function () {
        toast.style.opacity = "0";
        setTimeout(function () {
          toast.style.display = "none";
        }, 1000); // Match this duration with the CSS transition duration
      }, 2000);
    }

    // remove the current task from the task list and remove it from localStorage
    remove_task(current_task.querySelector(".remove"));
  }
}

function update_timer(seconds) {
  var timer_value = ui_doc().getElementById("timer-value");
  timer_value.innerHTML = format_time(seconds);
  document.title = format_time(seconds);
  update_fill();
  update_gamification_panel();
  update_control_buttons();
  update_hover_controls();
}

function update_float_button() {
  var btn = ui_doc().getElementById("float-button");
  if (!btn) return;
  var floating = !!(window.keytimerFloat && window.keytimerFloat.active);
  btn.classList.toggle("active", floating);
  btn.title = floating
    ? "Stop floating and return to the timer window (F)"
    : "Float on top of other windows (F)";
}

var ICON_PLAY =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>';
var ICON_PAUSE =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>';

function update_control_buttons() {
  const playPauseBtn = ui_doc().getElementById("play-pause-btn");
  if (playPauseBtn) {
    var want = timer_paused ? "play" : "pause";
    if (playPauseBtn.getAttribute("data-icon") !== want) {
      playPauseBtn.innerHTML = timer_paused ? ICON_PLAY : ICON_PAUSE;
      playPauseBtn.setAttribute("data-icon", want);
    }
    playPauseBtn.title = timer_paused ? "Resume (Space)" : "Pause (Space)";
    playPauseBtn.setAttribute("aria-label", timer_paused ? "Resume" : "Pause");
  }
}

function countdown() {
  if (current_timer === 0) {
    timer_complete();
    return;
  }
  if (!current_timer) {
    current_timer = start_timer_seconds;
    timer_deadline_ms = Date.now() + current_timer * 1000;
  }
  if (timer_deadline_ms) {
    current_timer = Math.max(
      0,
      Math.round((timer_deadline_ms - Date.now()) / 1000),
    );
  } else {
    current_timer--;
  }
  update_timer(current_timer);
}

function start_timer() {
  timer_clear_interval(interval);
  interval = null;
  // Track the end time from the wall clock so the countdown stays accurate
  // even if the browser delays timer ticks (e.g. hidden or minimized window)
  timer_deadline_ms =
    typeof current_timer === "number" && !isNaN(current_timer)
      ? Date.now() + current_timer * 1000
      : null;
  interval = timer_set_interval(function () {
    countdown();
  }, 1000);
  ui_doc().querySelector("#paused-message").style.display = "none";
  timer_paused = false;
  ui_doc().querySelector("#timer").classList.remove("paused");
  update_control_buttons();
  // Always resume points tracking if this is a task timer and timer is not complete
  if (is_task_timer_running && timer_is_complete === 0) start_points_tracking();
}

function pause_timer() {
  timer_clear_interval(interval);
  interval = null;
  ui_doc().querySelector("#paused-message").style.display = "flex";
  timer_paused = true;
  ui_doc().querySelector("#timer").classList.add("paused");
  update_control_buttons();
  stop_points_tracking();
  // if the timer has completed and user pauses it, assume they want to reset it as well
  if (timer_is_complete == 1) {
    reset_timer();
  }
}

function toggle_audio(audio_checkbox) {
  if (audio_checkbox.checked == true) {
    play_audio_on_complete = true;
  } else {
    play_audio_on_complete = false;
  }
}

function handle_custom_audio(file_input) {
  if (file_input.files && file_input.files[0]) {
    var file = file_input.files[0];
    var reader = new FileReader();
    reader.onload = function (e) {
      custom_audio_file = e.target.result;
      save_config();
    };
    reader.readAsDataURL(file);
  } else {
    custom_audio_file = null;
  }
}

// The timer color used to be the fill color itself; it is now the accent
// that the fill, bar and switches are tinted from.
var DEFAULT_ACCENT = "#2f7d6d";
var OLD_DEFAULT_BGCOLOR = "#cc6633";

function change_bgcolor(color_input) {
  // Accepts a color string or the color input element
  if (color_input && typeof color_input === "object") color_input = color_input.value;
  if (
    typeof color_input === "string" &&
    color_input.length > 0 &&
    color_input.length <= 7 &&
    color_input.substring(0, 1) == "#"
  ) {
    [document.body, ui_doc().body].forEach(function (b) {
      if (b) b.style.setProperty("--accent", color_input);
    });
    update_swatches(color_input);
  }
}

function update_swatches(color) {
  color = String(color || "").toLowerCase();
  var matched = false;
  ui_doc().querySelectorAll(".swatch").forEach(function (sw) {
    var on = sw.getAttribute("data-color") === color;
    if (on) matched = true;
    sw.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var picker = ui_doc().getElementById("config_bgcolor");
  if (picker) picker.classList.toggle("selected", !matched);
}

// Light, dark or follow the system; fill the window or show a bar
var dark_media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function apply_appearance() {
  var theme_el = ui_doc().getElementById("config_theme");
  var progress_el = ui_doc().getElementById("config_progress_style");
  var theme = (theme_el && theme_el.value) || "auto";
  var progress = (progress_el && progress_el.value) || "fill";
  var dark = theme === "dark" || (theme === "auto" && dark_media && dark_media.matches);
  [document.body, ui_doc().body].forEach(function (b) {
    if (!b) return;
    b.classList.toggle("theme-dark", !!dark);
    b.classList.toggle("progress-bar", progress === "bar");
  });
  // Keep segmented controls in step with their hidden inputs
  ui_doc().querySelectorAll(".segmented").forEach(function (group) {
    var target = ui_doc().getElementById(group.getAttribute("data-target"));
    if (!target) return;
    group.querySelectorAll("button").forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-value") === target.value ? "true" : "false");
    });
  });
}

function hookup_appearance_controls() {
  ui_doc().querySelectorAll(".segmented").forEach(function (group) {
    var target = ui_doc().getElementById(group.getAttribute("data-target"));
    if (!target) return;
    group.querySelectorAll("button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        target.value = btn.getAttribute("data-value");
        apply_appearance();
        save_config();
      });
    });
  });
  ui_doc().querySelectorAll(".swatch").forEach(function (sw) {
    sw.addEventListener("click", function () {
      var picker = ui_doc().getElementById("config_bgcolor");
      picker.value = sw.getAttribute("data-color");
      change_bgcolor(picker.value);
      save_config();
    });
  });
  if (dark_media) {
    var on_change = function () {
      apply_appearance();
    };
    if (dark_media.addEventListener) dark_media.addEventListener("change", on_change);
    else if (dark_media.addListener) dark_media.addListener(on_change);
  }
}

function restore_config() {
  // read data from localstorage and restore form values
  var config = JSON.parse(localStorage.getItem("config"));

  if (config) {
    if (
      ui_doc().getElementById("config_ding") &&
      ui_doc().getElementById("config_bgcolor") &&
      ui_doc().getElementById("config_custom_audio")
    ) {
      // set the HTML values and then hit each of the methods to read
      ui_doc().getElementById("config_ding").checked = config["ding"];
      // People who never changed the old orange default get the new default
      if (!config["bgcolor"] || String(config["bgcolor"]).toLowerCase() === OLD_DEFAULT_BGCOLOR) {
        config["bgcolor"] = DEFAULT_ACCENT;
      }
      ui_doc().getElementById("config_bgcolor").value = config["bgcolor"];
      if (config["theme"] && ui_doc().getElementById("config_theme")) {
        ui_doc().getElementById("config_theme").value = config["theme"];
      }
      if (config["progress_style"] && ui_doc().getElementById("config_progress_style")) {
        ui_doc().getElementById("config_progress_style").value = config["progress_style"];
      }
      toggle_audio(ui_doc().getElementById("config_ding"));

      // restore custom audio file if available
      if (config["custom_audio"]) {
        custom_audio_file = config["custom_audio"];
      }

      // restore background color
      change_bgcolor(config["bgcolor"]);

      // restore default timer length (in minutes)
      if (config["default_timer_length"]) {
        set_timer(config["default_timer_length"]);
      }

      // restore daily points threshold
      if (config["daily_points_threshold"]) {
        daily_points_threshold = config["daily_points_threshold"];
        if (ui_doc().getElementById("config_points_threshold")) {
          ui_doc().getElementById("config_points_threshold").value = daily_points_threshold;
        }
      }

      // restore show_scoring
      if (typeof config["show_scoring"] === 'undefined') {
        show_scoring = false;
      } else {
        show_scoring = config["show_scoring"];
      }
      if (ui_doc().getElementById("config_show_scoring")) {
        ui_doc().getElementById("config_show_scoring").checked = show_scoring;
      }
      update_gamification_panel();

      // restore mode (focus or classroom)
      if (config["mode"] && ui_doc().getElementById("config_mode")) {
        ui_doc().getElementById("config_mode").value = config["mode"];
      }

      // restore repeat_alarm (default off)
      repeat_alarm = config["repeat_alarm"] === true;
      if (ui_doc().getElementById("config_repeat_alarm")) {
        ui_doc().getElementById("config_repeat_alarm").checked = repeat_alarm;
      }

      // restore show_hover_controls
      if (typeof config["show_hover_controls"] === 'undefined') {
        show_hover_controls = false;
      } else {
        show_hover_controls = config["show_hover_controls"];
      }
      if (ui_doc().getElementById("config_show_hover_controls")) {
        ui_doc().getElementById("config_show_hover_controls").checked = show_hover_controls;
      }
      update_hover_controls();

      // restore resurface_existing_window (default: true)
      var resurface_existing_window = true;
      if (typeof config["resurface_existing_window"] !== 'undefined') {
        resurface_existing_window = config["resurface_existing_window"];
      }
      if (ui_doc().getElementById("config_resurface_existing_window")) {
        ui_doc().getElementById("config_resurface_existing_window").checked = resurface_existing_window;
      }
      // Sync with chrome.storage.local for background script access
      if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
        chrome.storage.local.set({ resurfaceExistingWindow: resurface_existing_window });
      }

      // restore always_on_top (desktop app only)
      if (window.electronAPI && window.electronAPI.isElectron) {
        window.electronAPI.getAlwaysOnTop().then((isAlwaysOnTop) => {
          if (ui_doc().getElementById("config_always_on_top")) {
            ui_doc().getElementById("config_always_on_top").checked = isAlwaysOnTop;
          }
        }).catch(() => {
          // Fallback to localStorage if Electron API fails
          if (typeof config["always_on_top"] !== 'undefined' && ui_doc().getElementById("config_always_on_top")) {
            ui_doc().getElementById("config_always_on_top").checked = config["always_on_top"];
            if (window.electronAPI) {
              window.electronAPI.setAlwaysOnTop(config["always_on_top"]);
            }
          }
        });
      }
    }
  } else {
    change_bgcolor(DEFAULT_ACCENT);

    // Default: show scoring OFF (opt-in)
    show_scoring = false;
    if (ui_doc().getElementById("config_show_scoring")) {
      ui_doc().getElementById("config_show_scoring").checked = false;
    }
    update_gamification_panel();

    // Default: show hover controls OFF (opt-in)
    show_hover_controls = false;
    if (ui_doc().getElementById("config_show_hover_controls")) {
      ui_doc().getElementById("config_show_hover_controls").checked = false;
    }
    update_hover_controls();

    // Default: resurface existing window ON
    if (ui_doc().getElementById("config_resurface_existing_window")) {
      ui_doc().getElementById("config_resurface_existing_window").checked = true;
    }
    // Sync with chrome.storage.local for background script access
    if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
      chrome.storage.local.set({ resurfaceExistingWindow: true });
    }
  }
}

function save_config() {
  // cycle through form elements and save the values to localstorage
  var config_data = {};
  config_data["default_timer_length"] = start_timer_seconds / 60; // current_timer is in seconds, need to convert to mins

  ui_doc().querySelectorAll(".config_el").forEach(function (o) {
    if (o.type == "checkbox") {
      config_data[o.name] = o.checked;
      if (o.name === "show_scoring") {
        show_scoring = o.checked;
      } else if (o.name === "show_hover_controls") {
        show_hover_controls = o.checked;
      } else if (o.name === "repeat_alarm") {
        repeat_alarm = o.checked;
      } else if (o.name === "resurface_existing_window") {
        // Sync with chrome.storage.local for background script access
        if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
          chrome.storage.local.set({ resurfaceExistingWindow: o.checked });
        }
      }
    } else if (o.type == "file") {
      // File input handled separately via handle_custom_audio function
      // Don't include file input in config data
    } else {
      config_data[o.name] = o.value;
      // Handle specific fields
      if (o.name === "daily_points_threshold") {
        config_data[o.name] = parseInt(o.value);
        daily_points_threshold = parseInt(o.value);
      }
    }
  });

  // Save custom audio file separately
  if (custom_audio_file) {
    config_data["custom_audio"] = custom_audio_file;
  }

  // store the combined data
  localStorage.setItem("config", JSON.stringify(config_data));

  // immediately set the new color, theme and progress style
  change_bgcolor(config_data["bgcolor"]);
  apply_appearance();

  // immediately update scoring panel visibility
  update_gamification_panel();

  // immediately update hover controls visibility
  update_hover_controls();

  // immediately update always on top (desktop app only)
  if (window.electronAPI && window.electronAPI.isElectron) {
    const alwaysOnTopCheckbox = ui_doc().getElementById("config_always_on_top");
    if (alwaysOnTopCheckbox) {
      window.electronAPI.setAlwaysOnTop(alwaysOnTopCheckbox.checked);
    }
  }
}

function populate_task_summary(task_data) {
  // calculate total time of tasks
  total_time = 0;
  for (i in task_data) {
    total_time += parseInt(task_data[i].estimate);
  }
  var task_summary = ui_doc().querySelector("#task-summary .sum");
  var total_hours = Math.floor(total_time / 60);
  var remainger_minutes = total_time % 60;
  var count = task_data ? task_data.length : 0;
  var parts = [];
  if (total_hours > 0) parts.push(total_hours + " h");
  if (remainger_minutes > 0 || total_hours === 0) parts.push(remainger_minutes + " min");
  task_summary.textContent =
    count === 0
      ? "No tasks yet"
      : count + (count === 1 ? " task · " : " tasks · ") + parts.join(" ") + " · press > to start the next one";
}

function restore_tasks() {
  // read from storage
  var task_data = JSON.parse(localStorage.getItem("tasks"));

  if (task_data) {
    for (i in task_data) {
      // call add_task for each, but override the saving
      add_task(task_data[i].name, task_data[i].estimate, false);
    }
  }

  populate_task_summary(task_data);
  hookup_task_buttons();
}

function add_task(new_task_name, new_task_estimate, save = true) {
  var task_template = ui_doc().querySelector(".task.template");
  var new_task = task_template.cloneNode(true);
  task_id = ui_doc().querySelectorAll("#tasks .task .start").length;
  new_task.classList.remove("template");
  // Task names are shown as plain text, never parsed as HTML
  new_task.querySelector(".name").textContent = new_task_name;
  new_task.querySelector(".name").title = new_task_name;
  new_task.querySelector(".mins").textContent = new_task_estimate + " min";
  new_task.querySelector(".start").setAttribute("aria-label", "Start " + new_task_name);
  new_task.querySelector(".remove").setAttribute("aria-label", "Remove " + new_task_name);
  new_task.querySelector(".start").setAttribute("minutes", new_task_estimate);
  new_task.querySelector(".start").setAttribute("description", new_task_name);
  new_task.setAttribute("task-id", task_id);
  // add draggable attribute
  new_task.setAttribute("draggable", "true");
  new_task.addEventListener("dragstart", handleDragStart);
  new_task.addEventListener("dragover", handleDragOver);
  new_task.addEventListener("drop", handleDrop);
  new_task.addEventListener("dragenter", handleDragEnter);
  new_task.addEventListener("dragleave", handleDragLeave);
  new_task.addEventListener("dragend", handleDragEnd);

  ui_doc().getElementById("tasks").appendChild(new_task);

  // add to store in localstorage
  if (save == true) {
    var task_data = JSON.parse(localStorage.getItem("tasks"));
    if (task_data) {
      var new_task_index = task_data.length;
    } else {
      task_data = [];
      var new_task_index = 0;
    }

    task_data[new_task_index] = new Object();
    task_data[new_task_index].name = new_task_name;
    task_data[new_task_index].estimate = new_task_estimate;

    localStorage.setItem("tasks", JSON.stringify(task_data));
  }

  // clear the input
  ui_doc().getElementById("new_task_input").value = "";
  ui_doc().getElementById("new_task_input").focus();
}

function process_add_task_form() {
  var new_task_input = ui_doc().getElementById("new_task_input");

  if (new_task_input.value) {
    if (new_task_input.value.trim() == "") {
      return false;
    }
    var temp = new_task_input.value.split(" - ");

    // catch for user entering value without a "-"
    if (temp.length == 1) {
      // if they started with a number, just forgot the "-" then let's assume that number is the time (i.e. "15 do some stuff")
      var str_split_on_space = new_task_input.value.split(" ");
      if (parseInt(str_split_on_space[0]) > 0) {
        // first item is an int, let's assume that's our time estimate
        var new_task_estimate = parseInt(str_split_on_space[0]);
        str_split_on_space.splice(0, 1);
        var new_task_name = str_split_on_space.join(" ");
      } else {
        // user didn't start with a number, so let's just set a default timer of 15 mins
        var new_task_name = temp[0].trim();
        var new_task_estimate = 15;
      }
    } else {
      var new_task_name = temp[1].trim();
      var new_task_estimate = temp[0].trim();
    }
    add_task(new_task_name, new_task_estimate);
    onboarding_on_task_added();
  }

  // make sure the newly added buttons have functioning start and remove buttons
  reset_tasks();
  return false;
}

function start_timer_from_task(task) {
  task_minutes = task.getAttribute("minutes");
  task_description = task.getAttribute("description");

  // clear input minutes so user can override task timer and start a new timer fresh
  input_minutes = "";

  is_task_timer_running = true;
  points_award_remaining_ms = 60000;
  points_last_award_time = Date.now();
  start_points_tracking();

  set_timer(task_minutes, task_description);
  reset_and_restart_timer();
  close_task();
}

function reset_tasks() {
  ui_doc().getElementById("tasks").innerHTML = "";
  restore_tasks();
}

function remove_task(task) {
  // get the task id
  var parent_node = task.parentNode;
  var task_index = parseInt(parent_node.getAttribute("task-id"));

  // remove from localStorage
  var task_data = JSON.parse(localStorage.getItem("tasks"));
  task_data.splice(task_index, 1);
  localStorage.setItem("tasks", JSON.stringify(task_data));

  // clear and restore tasks from localStorage
  reset_tasks();
}

function hookup_task_input() {
  // hookup the form itself (to capture enter/submit actions)
  ui_doc().querySelector("#new_task_form").addEventListener("submit", (e) => {
    process_add_task_form();
    e.preventDefault();
    return false;
  });

  // hookup the add button
  ui_doc().querySelector("#new_task_submit").addEventListener("click", () => {
    process_add_task_form();
  });
}

// --- Drag and Drop Handlers ---
var dragSrcEl = null;

function handleDragStart(e) {
  this.classList.add('dragging');
  dragSrcEl = this;

  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/html', this.innerHTML);
}

function handleDragOver(e) {
  if (e.preventDefault) {
    e.preventDefault(); // Necessary. Allows us to drop.
  }
  e.dataTransfer.dropEffect = 'move';
  this.classList.add('drag-over');
  return false;
}

function handleDragEnter(e) {
  this.classList.add('drag-over');
}

function handleDragLeave(e) {
  this.classList.remove('drag-over');
}

function handleDrop(e) {
  if (e.stopPropagation) {
    e.stopPropagation(); // stops the browser from redirecting.
  }

  // Don't do anything if dropping the same column we're dragging.
  if (dragSrcEl != this) {
    // Use insertBefore for reordering DOM nodes to preserve event listeners

    const tasksContainer = ui_doc().getElementById('tasks');
    const children = Array.from(tasksContainer.children);
    const srcIndex = children.indexOf(dragSrcEl);
    const targetIndex = children.indexOf(this);

    if (srcIndex < targetIndex) {
      // Dragging downwards: Insert after the target (before target's next sibling)
      tasksContainer.insertBefore(dragSrcEl, this.nextSibling);
    } else {
      // Dragging upwards: Insert before the target
      tasksContainer.insertBefore(dragSrcEl, this);
    }

    // Save the new order
    update_task_order_from_dom();
  }

  return false;
}

function handleDragEnd(e) {
  this.classList.remove('dragging');

  var tasks = ui_doc().querySelectorAll('#tasks .task');
  [].forEach.call(tasks, function (task) {
    task.classList.remove('drag-over');
  });
}

function update_task_order_from_dom() {
  var tasks = ui_doc().querySelectorAll('#tasks .task');
  var task_data = [];

  // Re-assign task-ids based on new order and rebuild data array
  tasks.forEach((task, index) => {
    task.setAttribute('task-id', index);

    var estimate = 0;
    var name = "";

    var startBtn = task.querySelector(".start");
    if (startBtn) {
      estimate = startBtn.getAttribute("minutes");
      name = startBtn.getAttribute("description");
    }

    var t = new Object();
    t.name = name;
    t.estimate = estimate;
    task_data.push(t);
  });

  localStorage.setItem("tasks", JSON.stringify(task_data));

  // Important: Update task summary for total time calculation
  populate_task_summary(task_data);
}

function hookup_task_buttons() {
  ui_doc().querySelectorAll("#task-list .start.button").forEach((el) => {
    el.addEventListener("click", () => {
      start_timer_from_task(el);
    });
  });
  ui_doc().querySelectorAll("#task-list .remove.button").forEach((el) => {
    el.addEventListener("click", (e) => {
      remove_task(el);
      e.preventDefault();
    });
  });
}

function init() {
  var mode_select = ui_doc().querySelector("#config_mode");
  if (mode_select) {
    mode_select.addEventListener("change", function () {
      apply_mode_preset(mode_select.value);
    });
  }

  // attach methods to page objects (since we're not allowed to do inline method calls from the HTML file)
  ui_doc()
    .querySelector("#close_task_list_button")
    .addEventListener("click", () => {
      close_task();
      return false;
    });

  ui_doc().querySelector("#config_ding").addEventListener("change", function () {
    toggle_audio(this);
  });

  ui_doc().querySelector("#config_custom_audio").addEventListener("change", function () {
    handle_custom_audio(this);
  });

  ui_doc().querySelector("#config_bgcolor").addEventListener("input", function () {
    change_bgcolor(this);
  });

  hookup_appearance_controls();

  // Settings save as they change; there is no Save button any more
  ui_doc().querySelectorAll("#config .config_el").forEach(function (el) {
    if (el.type === "file" || el.type === "hidden") return;
    el.addEventListener("change", function () {
      // let the specific handlers above run first
      setTimeout(save_config, 0);
    });
  });

  // Add validation for daily points threshold input
  ui_doc().querySelector("#config_points_threshold").addEventListener("blur", function () {
    var value = parseInt(this.value);
    var min = parseInt(this.min);
    var max = parseInt(this.max);

    // Store the previous valid value
    var previousValue = daily_points_threshold || 100;

    // Validate the input
    if (isNaN(value) || value < min || value > max) {
      // Reset to previous valid value
      this.value = previousValue;
      daily_points_threshold = previousValue;
    } else {
      // Update the threshold with the new valid value
      daily_points_threshold = value;
    }
  });

  // Add input validation for immediate feedback
  ui_doc().querySelector("#config_points_threshold").addEventListener("input", function () {
    var value = parseInt(this.value);
    var min = parseInt(this.min);
    var max = parseInt(this.max);

    // If the input is empty, allow it (user might be typing)
    if (this.value === "") {
      return;
    }

    // If the value is invalid, show visual feedback
    if (isNaN(value) || value < min || value > max) {
      this.style.borderColor = "#ff0000";
    } else {
      this.style.borderColor = "";
    }
  });

  ui_doc()
    .querySelector("#save_config_button")
    .addEventListener("click", () => {
      close_config();
    });

  // Apply always on top immediately when checkbox is toggled (desktop app only)
  if (window.electronAPI && window.electronAPI.isElectron) {
    const alwaysOnTopCheckbox = ui_doc().getElementById("config_always_on_top");
    if (alwaysOnTopCheckbox) {
      alwaysOnTopCheckbox.addEventListener("change", (e) => {
        window.electronAPI.setAlwaysOnTop(e.target.checked);
      });
    }
  }

  // Float-on-top button (Chrome extension only; hidden where unsupported)
  var float_button = ui_doc().getElementById("float-button");
  if (float_button && window.keytimerFloat && window.keytimerFloat.supported) {
    // flex, like the other toolbar buttons, so the icon stays centered
    float_button.style.display = "flex";
    var float_shortcut = ui_doc().getElementById("float-shortcut");
    if (float_shortcut) float_shortcut.style.display = "";
    float_button.addEventListener("click", function () {
      window.keytimerFloat.toggle();
    });
    update_float_button();
  }

  // Add settings button click event
  ui_doc()
    .querySelector("#settings-button")
    .addEventListener("click", () => {
      if (config_is_showing) {
        close_config();
      } else {
        open_config();
      }
    });

  // Add task list button click event
  ui_doc()
    .querySelector("#tasklist-button")
    .addEventListener("click", () => {
      if (task_is_showing) {
        close_task();
      } else {
        open_task();
      }
    });

  // Add hover control button events
  ui_doc()
    .querySelector("#play-pause-btn")
    .addEventListener("click", () => {
      if (timer_paused) {
        start_timer();
      } else {
        pause_timer();
      }
    });

  ui_doc()
    .querySelector("#reset-btn")
    .addEventListener("click", () => {
      reset_and_restart_timer();
    });

  //hookup_task_buttons()
}

var window_height = window.innerHeight;
var window_width = window.innerWidth;
var window_x = window.screenLeft;
var window_y = window.screenTop;
var config_is_showing = 0;
var task_is_showing = 0;
var play_audio_on_complete = 1;
var custom_audio_file = null;


// --- First-run walkthrough and modes ---
// A few one-time hints teach the main features by doing: start a timer,
// then the task list, then the > key. Progress is kept in localStorage.
var ONBOARDING_KEY = "onboarding";
var hint_timeout = null;

function onboarding_state() {
  try {
    return JSON.parse(localStorage.getItem(ONBOARDING_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function onboarding_mark(step) {
  var state = onboarding_state();
  state[step] = true;
  localStorage.setItem(ONBOARDING_KEY, JSON.stringify(state));
}

function show_hint(text, ms) {
  var hint = ui_doc().getElementById("hint");
  if (!hint) return;
  hint.textContent = text;
  hint.style.display = "flex";
  clearTimeout(hint_timeout);
  if (ms) {
    hint_timeout = setTimeout(hide_hint, ms);
  }
}

function hide_hint() {
  var hint = ui_doc().getElementById("hint");
  if (hint) hint.style.display = "none";
  clearTimeout(hint_timeout);
}

// Returns true when this is a brand-new user who hasn't started a timer yet.
function onboarding_start() {
  var state = onboarding_state();
  var is_new_user = !localStorage.getItem("config") && !state.timer_set;
  var has_tasks = false;
  try {
    has_tasks = (JSON.parse(localStorage.getItem("tasks")) || []).length > 0;
  } catch (e) {}

  // People who already use the task list don't need its tips
  if (has_tasks) {
    onboarding_mark("tasks_tip");
    onboarding_mark("next_tip");
  }

  if (is_new_user) {
    show_hint("Type minutes, like 25, then Enter. Teacher? Press ? for Classroom mode.");
    return true;
  }
  onboarding_mark("timer_set");
  return false;
}

function onboarding_on_timer_set() {
  if (!onboarding_state().timer_set) {
    onboarding_mark("timer_set");
    hide_hint();
  }
}

function onboarding_on_timer_complete() {
  if (!onboarding_state().tasks_tip) {
    onboarding_mark("tasks_tip");
    show_hint("Tip: press T to plan tasks, like \"25 - Write report\".", 15000);
  }
}

function onboarding_on_task_added() {
  if (!onboarding_state().next_tip) {
    onboarding_mark("next_tip");
    var toast = ui_doc().getElementById("toast");
    if (!toast) return;
    var original = toast.textContent;
    toast.textContent = "Tip: click start on a task. Press > when you finish to start the next one.";
    toast.style.display = "block";
    toast.style.opacity = "1";
    setTimeout(function () {
      toast.style.opacity = "0";
      setTimeout(function () {
        toast.style.display = "none";
        toast.textContent = original;
      }, 1000);
    }, 6000);
  }
}

// Modes are presets: picking one sets a few settings, which the user can
// still change one by one afterwards.
var MODE_PRESETS = {
  focus: { show_scoring: true, repeat_alarm: false, show_hover_controls: false },
  classroom: { show_scoring: false, repeat_alarm: true, show_hover_controls: true },
};

function apply_mode_preset(mode) {
  var preset = MODE_PRESETS[mode];
  if (!preset) return;
  Object.keys(preset).forEach(function (name) {
    var el = ui_doc().getElementById("config_" + name);
    if (el) el.checked = preset[name];
  });
}

// designed to be initiated after page loads in index.html
window.onload = function () {
  document.onkeypress = function (e) {
    catch_keypress(e);
  };
  document.onkeydown = function (e) {
    catch_onkeydown(e);
  }; // needed for Escape key handling

  // Show always on top setting only in Electron (desktop app)
  if (window.electronAPI && window.electronAPI.isElectron) {
    const alwaysOnTopRow = ui_doc().getElementById('always-on-top-row');
    if (alwaysOnTopRow) {
      alwaysOnTopRow.style.display = 'flex';
    }
  }

  restore_config();
  apply_appearance();
  restore_tasks();
  restore_gamification_data();
  init();
  // A brand-new user sees a hint instead of a timer that is already counting down
  if (!onboarding_start()) {
    start_timer();
  }
  hookup_task_input();
  update_hover_controls(); // Initialize hover controls visibility

  // Responsive font size for timer description
  window.addEventListener('resize', () => fitTextToContainer("timer-description"));

  // Save window state to localStorage (for extension persistence)
  function saveWindowStateToStorage() {
    try {
      const state = {
        width: window.outerWidth,
        height: window.outerHeight,
        left: window.screenX || window.screenLeft,
        top: window.screenY || window.screenTop
      };
      localStorage.setItem('windowState', JSON.stringify(state));
    } catch (e) {
      // Ignore errors (e.g., in contexts where localStorage isn't available)
    }
  }

  // Load and apply saved window state (only in extension context)
  function loadWindowStateFromStorage() {
    try {
      const saved = localStorage.getItem('windowState');
      if (saved) {
        const state = JSON.parse(saved);
        // Only apply if we're in a popup window (extension context)
        // Don't try to resize in desktop app
        if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
          // We're in extension context - send message to background script to restore position
          // The window itself can't resize/move, but the background script can
          window.chrome.runtime.sendMessage({
            action: 'restoreWindowState',
            state: state
          });
        }
      }
    } catch (e) {
      // Ignore errors
    }
  }

  // Save window state on move/resize (debounced)
  let saveStateTimeout;
  function debouncedSaveWindowState() {
    clearTimeout(saveStateTimeout);
    saveStateTimeout = setTimeout(saveWindowStateToStorage, 500);
  }

  window.addEventListener('resize', debouncedSaveWindowState);
  window.addEventListener('move', debouncedSaveWindowState);

  // Load state on page load
  loadWindowStateFromStorage();
};
