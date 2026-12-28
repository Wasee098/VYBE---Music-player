'use strict';

const { app, BrowserWindow, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Keep userData (localStorage, IndexedDB, preferences) in a stable VYBE folder
app.setName('VYBE');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.wasee.vybe');
}

// Enforce single instance so two windows do not compete over IndexedDB/localStorage locks
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  const DIST_DIR = path.resolve(__dirname, '..', 'dist');
  const DIST_INDEX = path.join(DIST_DIR, 'index.html');
  const DIST_DIR_URL = pathToFileURL(DIST_DIR + path.sep).href.toLowerCase();

  let mainWindow = null;

  function getAllowedDevUrl() {
    if (app.isPackaged) return null;
    const candidate = process.env.ELECTRON_START_URL;
    if (!candidate) return null;
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  }

  function isAllowedAppUrl(targetUrl, devUrl) {
    try {
      const parsed = new URL(targetUrl);
      if (devUrl && parsed.origin === devUrl.origin) {
        return true;
      }
      if (parsed.protocol === 'file:') {
        return parsed.href.toLowerCase().startsWith(DIST_DIR_URL);
      }
      return false;
    } catch {
      return false;
    }
  }

  function getWindowIconPath() {
    const iconName = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
    return path.join(__dirname, iconName);
  }

  function createMainWindow() {
    const devUrl = getAllowedDevUrl();

    const win = new BrowserWindow({
      title: 'VYBE',
      width: 1280,
      height: 820,
      minWidth: 360,
      minHeight: 560,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      icon: getWindowIconPath(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    });

    mainWindow = win;

    // Deny in-app popups; only open explicit https: links in the OS browser
    win.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:') {
          void shell.openExternal(parsed.href);
        }
      } catch {
        // Ignore malformed URLs
      }
      return { action: 'deny' };
    });

    // Restrict navigation to the bundled dist/ directory (or local dev origin when unpackaged)
    win.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isAllowedAppUrl(targetUrl, devUrl)) {
        event.preventDefault();
      }
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show();
      }
    });

    win.on('closed', () => {
      if (mainWindow === win) {
        mainWindow = null;
      }
    });

    if (devUrl) {
      void win.loadURL(devUrl.href);
    } else {
      void win.loadFile(DIST_INDEX);
    }

    return win;
  }

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    // Ensure pending localStorage/IndexedDB writes are flushed cleanly before exit
    try {
      session.defaultSession.flushStorageData();
    } catch {
      // Ignore flush errors during shutdown
    }
  });

  app.whenReady().then(() => {
    // Allow only offline media-player fullscreen; deny camera/mic/geolocation/etc.
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'fullscreen');
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      return permission === 'fullscreen';
    });

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
