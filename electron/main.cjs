// Electron must be loaded before Node built-ins in this build. Putting
// require('node:fs') first can terminate the main process during bootstrap.
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, nativeImage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

try {
  const bootLog = process.env.WENQU_BOOT_LOG || path.join(__dirname, '..', 'electron-boot.log');
  fs.appendFileSync(bootLog, `boot ${new Date().toISOString()} argv=${JSON.stringify(process.argv)}\n`);
} catch {
  // diagnostics only
}
process.on('uncaughtException', (error) => {
  try {
    fs.appendFileSync(process.env.WENQU_BOOT_LOG || path.join(__dirname, '..', 'electron-boot.log'), `uncaught ${error?.stack || error}\n`);
  } catch {}
  process.exit(1);
});

app.setName('问渠');
app.setAppUserModelId('com.wenqu.study');
if (!process.argv.some((arg) => arg.startsWith('--user-data-dir'))) {
  const userDataPath = path.join(process.env.APPDATA || app.getPath('appData'), 'Wenqu', 'electron');
  try {
    fs.mkdirSync(userDataPath, { recursive: true });
    app.setPath('userData', userDataPath);
    app.commandLine.appendSwitch('user-data-dir', userDataPath);
  } catch (error) {
    fs.appendFileSync(path.join(__dirname, '..', 'electron-boot.log'), `userData error ${error?.stack || error}\n`);
  }
}
app.disableHardwareAcceleration();

const serverOnly = process.argv.includes('--server-only');
let mainWindow = null;
let tray = null;
let serverInstance = null;
let isQuitting = false;
let closeHintShown = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function pairUrl() {
  if (!serverInstance) return '';
  const base = serverInstance.lanUrls[0] || serverInstance.url;
  return `${base}/?token=${encodeURIComponent(serverInstance.token)}`;
}

function openWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.png');
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) image = nativeImage.createFromPath(path.join(app.getAppPath(), 'public', 'icon-192.png'));
  tray = new Tray(image.resize({ width: 18, height: 18 }));
  tray.setToolTip('问渠 · 手机访问已开启');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开问渠', click: openWindow },
    {
      label: '复制手机访问地址',
      click: () => {
        const url = pairUrl();
        if (url) {
          clipboard.writeText(url);
          tray.displayBalloon({ title: '问渠', content: '手机访问地址已复制。请确保手机连接同一 Wi-Fi。' });
        }
      },
    },
    { label: '在浏览器中打开', click: () => serverInstance && shell.openExternal(serverInstance.url) },
    { type: 'separator' },
    {
      label: '退出问渠',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]));
  tray.on('double-click', openWindow);
}

function makeSureWindowShows() {
  const timer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }, 1400);
  mainWindow?.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
    }, 300);
  });
  mainWindow?.once('closed', () => clearTimeout(timer));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    title: '问渠',
    backgroundColor: '#f3eee3',
    icon: path.join(app.getAppPath(), 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.loadURL(serverInstance.url);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Some Windows GPU/remote-desktop combinations do not emit ready-to-show.
  makeSureWindowShows();

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== new URL(serverInstance.url).origin) {
        event.preventDefault();
        shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!closeHintShown && tray) {
      closeHintShown = true;
      tray.displayBalloon({
        title: '问渠仍在运行',
        content: '窗口已收进托盘。手机仍可通过同一 Wi-Fi 访问；右键托盘图标可以退出。',
      });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function startServer() {
  const dataDir = process.env.WENQU_DATA_DIR || path.join(process.env.APPDATA || app.getPath('appData'), 'Wenqu', 'data');
  const port = Number(process.env.WENQU_PORT || 5199);
  const serverModule = await import(pathToFileURL(path.join(app.getAppPath(), 'server', 'server.mjs')).href);
  serverInstance = await serverModule.startWenquServer({
    distDir: path.join(app.getAppPath(), 'dist'),
    dataDir,
    port,
    desktop: true,
    onLog: (message) => console.log(message),
  });
  return serverInstance;
}

async function start() {
  Menu.setApplicationMenu(null);
  await startServer();
  createWindow();
  createTray();
}

if (serverOnly) {
  // A lightweight headless mode, useful when running 问渠 on a small always-on PC.
  startServer()
    .then((instance) => {
      console.log(`问渠 headless server: ${instance.url}`);
      console.log(`手机访问: ${instance.lanUrls[0] || instance.url}/?token=${instance.token}`);
    })
    .catch((error) => {
      dialog.showErrorBox('问渠服务启动失败', error instanceof Error ? error.stack || error.message : String(error));
      app.quit();
    });
} else {
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox('问渠启动失败', error instanceof Error ? error.stack || error.message : String(error));
    isQuitting = true;
    app.quit();
  });
}

app.on('before-quit', (event) => {
  if (isQuitting && serverInstance) {
    // The server is closed asynchronously, but the process can exit safely afterwards.
    serverInstance.close().catch(() => undefined);
    serverInstance = null;
    return;
  }
  if (!isQuitting) {
    event.preventDefault();
    isQuitting = true;
    const close = serverInstance ? serverInstance.close() : Promise.resolve();
    close.finally(() => app.quit());
  }
});

app.on('window-all-closed', () => {
  // Keep running in the tray so the phone can still connect.
});
