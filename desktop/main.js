const { app, BrowserWindow, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;

// Window state management
function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  const statePath = getWindowStatePath();
  try {
    if (fs.existsSync(statePath)) {
      const data = fs.readFileSync(statePath, 'utf8');
      const state = JSON.parse(data);
      
      // Validate that the saved position is still on a valid display
      if (state.x !== undefined && state.y !== undefined) {
        const displays = screen.getAllDisplays();
        const isPositionValid = displays.some(display => {
          return state.x >= display.bounds.x &&
                 state.x < display.bounds.x + display.bounds.width &&
                 state.y >= display.bounds.y &&
                 state.y < display.bounds.y + display.bounds.height;
        });
        
        if (isPositionValid) {
          return state;
        }
      }
    }
  } catch (error) {
    console.error('Error loading window state:', error);
  }
  
  // Return defaults if no valid state found
  return {
    width: 300,
    height: 100,
    x: undefined,
    y: undefined
  };
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  
  const bounds = mainWindow.getBounds();
  const state = {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y
  };
  
  try {
    const statePath = getWindowStatePath();
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
  } catch (error) {
    console.error('Error saving window state:', error);
  }
}

// Load always on top setting from config
function getAlwaysOnTopSetting() {
  const configPath = path.join(app.getPath('userData'), 'config.json');
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf8');
      const config = JSON.parse(data);
      return config.alwaysOnTop === true;
    }
  } catch (error) {
    console.error('Error loading always on top setting:', error);
  }
  return false; // Default to false
}

// Save always on top setting to config
function saveAlwaysOnTopSetting(value) {
  const configPath = path.join(app.getPath('userData'), 'config.json');
  try {
    let config = {};
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf8');
      config = JSON.parse(data);
    }
    config.alwaysOnTop = value;
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  } catch (error) {
    console.error('Error saving always on top setting:', error);
  }
}

function createWindow() {
  // Determine icon path based on platform
  let iconPath;
  if (process.platform === 'win32') {
    iconPath = path.join(__dirname, 'assets/icon.ico');
  } else if (process.platform === 'darwin') {
    // Use high-res icon for macOS
    const highResIcon = path.join(__dirname, 'assets/icon-1024.png');
    iconPath = fs.existsSync(highResIcon) ? highResIcon : path.join(__dirname, 'assets/icon.png');
  } else {
    iconPath = path.join(__dirname, 'assets/icon.png');
  }

  // Load saved window state
  const windowState = loadWindowState();
  
  // Load always on top setting
  const alwaysOnTop = getAlwaysOnTopSetting();

  // Create the browser window with saved state
  // For App Store screenshot: use 1280x800
  const screenshotMode = process.env.APP_STORE_SCREENSHOT === 'true';
  const defaultWidth = screenshotMode ? 1280 : (windowState.width || 300);
  const defaultHeight = screenshotMode ? 800 : (windowState.height || 100);
  
  mainWindow = new BrowserWindow({
    width: defaultWidth,
    height: defaultHeight,
    x: windowState.x,
    y: windowState.y,
    minWidth: 200,
    minHeight: 100,
    frame: true,
    alwaysOnTop: alwaysOnTop,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: iconPath,
    show: false // Don't show until ready to prevent flash
  });

  // Keep the window title as the app name (the shared page title is 'Task Timer')
  mainWindow.setTitle('KeyTimer');
  mainWindow.on('page-title-updated', (e) => e.preventDefault());

  // The music window goes away with the timer
  mainWindow.on('closed', () => closeMusicWindow());

  // Load the index.html file
  mainWindow.loadFile(path.join(__dirname, '../src/index.html'));

  // Open DevTools in development (optional)
  // mainWindow.webContents.openDevTools();

  // Show window when ready to prevent positioning issues
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Save window state on move
  mainWindow.on('moved', () => {
    saveWindowState();
  });

  // Save window state on resize (with debounce to avoid too many writes)
  let resizeTimeout;
  mainWindow.on('resize', () => {
    const [width, height] = mainWindow.getSize();
    if (width < 200) mainWindow.setSize(200, height);
    if (height < 100) mainWindow.setSize(width, 100);
    
    // Debounce save to avoid excessive file writes
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      saveWindowState();
    }, 500);
  });

  // Save window state when window is closed
  mainWindow.on('closed', () => {
    saveWindowState();
    mainWindow = null;
  });
}

// Set app name for proper display in task switcher/dock
app.setName('KeyTimer');

// This method will be called when Electron has finished initialization
app.whenReady().then(() => {
  // Set app icon for macOS dock (needed for development mode)
  if (process.platform === 'darwin') {
    // Use high-res icon for better quality in dock
    const iconPath = path.join(__dirname, 'assets/icon-1024.png');
    if (fs.existsSync(iconPath)) {
      app.dock.setIcon(iconPath);
    } else {
      // Fallback to regular icon if high-res doesn't exist
      app.dock.setIcon(path.join(__dirname, 'assets/icon.png'));
    }
  }

  createWindow();

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// IPC handlers for always on top
ipcMain.handle('set-always-on-top', (event, flag) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(flag);
    saveAlwaysOnTopSetting(flag);
    return true;
  }
  return false;
});

ipcMain.handle('get-always-on-top', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow.isAlwaysOnTop();
  }
  return getAlwaysOnTopSetting();
});

// Focus music from a YouTube link. YouTube won't play inside the timer's
// file:// page, and its player must stay visible, so it gets its own small
// window that loads our player page from GitHub Pages and plays and pauses
// with the timer.
const MUSIC_PAGE = 'https://cydeswype.github.io/visual-timer/youtube-player.html';
let musicWindow = null;
let musicVideo = '';
let musicWanted = { playing: false, volume: 60 };

function musicRun(cmd, value) {
  if (!musicWindow || musicWindow.isDestroyed()) return;
  const js = 'window.keytimerYtCommand && window.keytimerYtCommand(' +
    JSON.stringify(String(cmd)) + ', ' + JSON.stringify(Number(value) || 0) + ')';
  musicWindow.webContents.executeJavaScript(js).catch(() => {});
}

function openMusicWindow(videoId) {
  const url = MUSIC_PAGE + '?v=' + encodeURIComponent(videoId);
  if (musicWindow && !musicWindow.isDestroyed()) {
    if (musicVideo !== videoId) {
      musicVideo = videoId;
      musicWindow.loadURL(url);
    }
    return;
  }
  musicVideo = videoId;

  // Place it beside the timer, kept on screen
  const width = 360;
  const height = 260;
  let x;
  let y;
  if (mainWindow && !mainWindow.isDestroyed()) {
    const b = mainWindow.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    x = b.x + b.width + 8;
    if (x + width > area.x + area.width) x = b.x - width - 8;
    x = Math.max(area.x, Math.min(x, area.x + area.width - width));
    y = Math.max(area.y, Math.min(b.y, area.y + area.height - height));
  }

  musicWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 240,
    minHeight: 200,
    title: 'KeyTimer music',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });
  musicWindow.on('page-title-updated', (e) => e.preventDefault());
  musicWindow.once('ready-to-show', () => musicWindow.showInactive());
  // Links in the player (like "Watch on YouTube") open in the browser
  musicWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https:\/\//.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  musicWindow.webContents.on('will-navigate', (e, target) => {
    if (!target.startsWith(MUSIC_PAGE)) {
      e.preventDefault();
      if (/^https:\/\//.test(target)) shell.openExternal(target);
    }
  });
  // Once the page loads, bring it to where the timer is
  musicWindow.webContents.on('did-finish-load', () => {
    musicRun('volume', musicWanted.volume);
    musicRun(musicWanted.playing ? 'play' : 'pause');
  });
  musicWindow.on('closed', () => {
    musicWindow = null;
    musicVideo = '';
  });
  musicWindow.loadURL(url);
}

function closeMusicWindow() {
  if (musicWindow && !musicWindow.isDestroyed()) musicWindow.close();
  musicWindow = null;
  musicVideo = '';
}

ipcMain.handle('music-youtube', (event, cmd, arg) => {
  if (cmd === 'start' && arg && /^[A-Za-z0-9_-]{11}$/.test(arg.id)) {
    musicWanted = { playing: true, volume: Number(arg.volume) || 0 };
    const reuse = musicWindow && !musicWindow.isDestroyed() && musicVideo === arg.id;
    openMusicWindow(arg.id);
    if (reuse) {
      musicRun('volume', musicWanted.volume);
      musicRun('play');
    }
  } else if (cmd === 'play' || cmd === 'pause') {
    musicWanted.playing = cmd === 'play';
    musicRun(cmd);
  } else if (cmd === 'volume') {
    musicWanted.volume = Number(arg) || 0;
    musicRun('volume', musicWanted.volume);
  } else if (cmd === 'close') {
    musicWanted.playing = false;
    closeMusicWindow();
  }
  return true;
});

// Save window state before app quits
app.on('before-quit', () => {
  saveWindowState();
});

// Quit when all windows are closed, except on macOS
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

