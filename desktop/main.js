// PGVERSE for Windows. A thin shell around the website, plus what a browser tab cannot do:
// it stays in the system tray so notifications keep arriving, and it can start with Windows.
const { app, BrowserWindow, Menu, Tray, nativeImage, session, shell } = require('electron');
const path = require('path');

const url = new URL(process.env.PGVERSE_URL || require('./config.json').url);
const icon = path.join(__dirname, 'build', 'icon.png');
let win = null;
let tray = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.dealpost.pgverse'); // Windows needs this to show notifications
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(start);
}

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const ours = (target) => { try { return new URL(target).origin === url.origin; } catch { return false; } };
const openOutside = (target) => { if (/^(https?|mailto|tel):/i.test(target)) shell.openExternal(target); };
const load = () => win.loadURL(new URL('/app', url).href).catch(() => {});

function start() {
  Menu.setApplicationMenu(null);
  // Only our own site may show notifications or use the clipboard. Everything else is refused.
  const allowed = (origin, permission) => ours(origin) && ['notifications', 'clipboard-sanitized-write'].includes(permission);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => done(allowed(details.requestingUrl, permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed(origin, permission));

  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560, icon, show: false, backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, // keep checking for notifications while hidden in the tray
    },
  });
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith(`blob:${url.origin}/`)) return { action: 'allow' }; // receipts and screenshots
    openOutside(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => {
    if (ours(e.url) || e.url.startsWith('file:')) return;
    e.preventDefault();
    openOutside(e.url);
  });
  win.webContents.on('did-fail-load', (e, code, description, failed, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: navigation replaced by another one
    win.loadFile(path.join(__dirname, 'offline.html'));
    if (!process.argv.includes('--hidden')) win.show();
  });
  // While the offline screen is up, keep trying quietly.
  setInterval(() => { if (win.webContents.getURL().startsWith('file:')) load(); }, 15000);
  require('electron').ipcMain.on('pgverse:show', (e) => { if (e.sender === win.webContents) show(); });
  require('electron').ipcMain.on('pgverse:retry', (e) => { if (e.sender === win.webContents) load(); });

  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
  tray.setToolTip('PGVERSE');
  tray.on('click', show);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open PGVERSE', click: show },
    {
      label: 'Start with Windows', type: 'checkbox', enabled: app.isPackaged,
      checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));

  load();
}
