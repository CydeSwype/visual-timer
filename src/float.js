// Float on top: moves the timer into a Document Picture-in-Picture window,
// which Chrome keeps above all other windows (any app, not just Chrome).
// https://developer.chrome.com/docs/web-platform/document-picture-in-picture
//
// Limits set by Chrome:
// - It must be opened by a click or key press (a user gesture).
// - Chrome shows one such window at a time, across all sites and extensions.
// - It closes when the window that opened it closes, so the original timer
//   window has to stay open (it can be minimized).
// - Script can't move it; the user drags it where they want it.
//
// The Mac app has its own always-on-top setting, so this stays off in Electron.
(function () {
  var isElectron = !!(window.electronAPI && window.electronAPI.isElectron);
  var supported = !isElectron && "documentPictureInPicture" in window;

  var state = {
    win: null,
    doc: null,
    placeholder: null,
    opening: false,
  };

  function copyStyles(targetDoc) {
    document.querySelectorAll('link[rel="stylesheet"], style').forEach(function (node) {
      if (node.tagName === "LINK") {
        var link = targetDoc.createElement("link");
        link.rel = "stylesheet";
        link.href = node.href; // absolute URL, so it resolves in the new window
        targetDoc.head.appendChild(link);
      } else {
        var style = targetDoc.createElement("style");
        style.textContent = node.textContent;
        targetDoc.head.appendChild(style);
      }
    });
  }

  function copyBodyAttributes(fromBody, toBody) {
    toBody.id = fromBody.id;
    toBody.className = fromBody.className;
    var style = fromBody.getAttribute("style");
    if (style !== null) toBody.setAttribute("style", style);
  }

  function moveContent(fromBody, toBody, before) {
    Array.prototype.slice.call(fromBody.childNodes).forEach(function (node) {
      if (node === state.placeholder) return;
      if (node.tagName === "SCRIPT") return; // scripts stay with the page that runs them
      toBody.insertBefore(node, before || null);
    });
  }

  function makePlaceholder() {
    var el = document.createElement("div");
    el.id = "float-placeholder";
    el.innerHTML =
      '<div class="float-placeholder-text">The timer is floating on top.<br>' +
      "Keep this window open (you can minimize it).</div>" +
      '<button type="button" class="float-placeholder-btn">Bring it back here</button>';
    el.querySelector("button").addEventListener("click", close);
    return el;
  }

  function closePanels() {
    // Settings and the task list resize the window, so close them first
    if (typeof config_is_showing !== "undefined" && config_is_showing && typeof close_config === "function") {
      close_config();
    }
    if (typeof task_is_showing !== "undefined" && task_is_showing && typeof close_task === "function") {
      close_task();
    }
  }

  function refreshLayout() {
    if (typeof fitTextToContainer === "function") fitTextToContainer("timer-description");
    if (typeof update_float_button === "function") update_float_button();
  }

  function forwardKeys(pipDoc) {
    // main.js listens for shortcuts on the original document; pass them on
    pipDoc.addEventListener("keypress", function (e) {
      if (typeof document.onkeypress === "function") document.onkeypress(e);
    });
    pipDoc.addEventListener("keydown", function (e) {
      if (typeof document.onkeydown === "function") document.onkeydown(e);
    });
  }

  async function open() {
    if (!supported || state.win || state.opening) return;
    state.opening = true;
    try {
      closePanels();
      var width = Math.max(220, window.innerWidth || 300);
      var height = Math.max(90, window.innerHeight || 100);
      var pip = await window.documentPictureInPicture.requestWindow({
        width: width,
        height: height,
      });

      copyStyles(pip.document);
      pip.document.title = document.title;
      copyBodyAttributes(document.body, pip.document.body);

      state.placeholder = makePlaceholder();
      moveContent(document.body, pip.document.body);
      document.body.appendChild(state.placeholder);
      document.body.classList.add("is-floating");

      state.win = pip;
      state.doc = pip.document;

      forwardKeys(pip.document);
      pip.addEventListener("resize", refreshLayout);
      // Fires when the user closes the window or we close it
      pip.addEventListener("pagehide", restore, { once: true });

      // Run the countdown on the visible floating window so Chrome doesn't throttle it
      if (typeof reschedule_timers === "function") reschedule_timers();
      refreshLayout();
    } catch (err) {
      console.warn("KeyTimer: could not open the floating window", err);
      showError();
    } finally {
      state.opening = false;
    }
  }

  function restore() {
    if (!state.doc) return;
    var pipBody = state.doc.body;
    // Keep any color changes made while floating
    copyBodyAttributes(pipBody, document.body);
    document.body.classList.remove("is-floating");
    var firstScript = document.body.querySelector("script");
    moveContent(pipBody, document.body, firstScript);
    if (state.placeholder && state.placeholder.parentNode) {
      state.placeholder.parentNode.removeChild(state.placeholder);
    }
    state.placeholder = null;
    state.win = null;
    state.doc = null;

    if (typeof reschedule_timers === "function") reschedule_timers();
    refreshLayout();
    // Bring the original window back up so the timer is visible again
    if (window.chrome && chrome.windows && chrome.windows.getCurrent) {
      try {
        chrome.windows.getCurrent(function (win) {
          if (chrome.runtime.lastError || !win) return;
          chrome.windows.update(win.id, { state: "normal", focused: true });
        });
      } catch (e) {}
    }
  }

  function close() {
    if (state.win) state.win.close(); // pagehide then calls restore()
  }

  function toggle() {
    if (state.win) {
      close();
    } else {
      open();
    }
  }

  function showError() {
    var el = document.getElementById("float-error");
    if (!el) return;
    el.style.display = "block";
    setTimeout(function () {
      el.style.display = "none";
    }, 4000);
  }

  window.keytimerFloat = {
    supported: supported,
    toggle: toggle,
    open: open,
    close: close,
    get active() {
      return !!state.win;
    },
    get win() {
      return state.win;
    },
    get doc() {
      return state.doc;
    },
  };
})();
