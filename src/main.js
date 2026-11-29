const path = require('node:path');
const { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, session, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { buildIceServers } = require('./ice');
const { pidForWindow } = require('./winaudio');

// Optional TURN config. Dev: .env in the project root. Installed app: telao.env in the app's data
// folder (%APPDATA%\Telao, easy to reach and kept across updates) or next to the .exe.
// Own file name, so an unrelated .env never gets loaded.
const envFiles = app.isPackaged
  ? [app.getPath('userData'), path.dirname(process.execPath)].map((d) => path.join(d, 'telao.env'))
  : [path.join(process.cwd(), '.env')];
for (const file of envFiles) {
  try {
    process.loadEnvFile(file);
    break;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`could not read ${file}:`, err.message); // missing file = STUN-only default
  }
}

let sources = [];
let chosen = null; // { id, audio: undefined | 'loopback' | 'loopbackAllDevices' | 'applicationLoopback:<pid>' }

ipcMain.handle('list-sources', async () => {
  sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  return sources.map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL(), screen: s.id.startsWith('screen:') }));
});

// audioMode: 'none' | 'system' (default output) | 'system-all' (every output) | 'window' (only the chosen window's process).
ipcMain.handle('choose-source', async (_e, id, audioMode) => {
  if (!sources.some((s) => s.id === id)) throw new Error('unknown source');
  if (!['none', 'system', 'system-all', 'window'].includes(audioMode)) throw new Error('unknown audio mode');
  let audio;
  if (audioMode === 'system') audio = 'loopback';
  // Chromium can't loop back one chosen output device (tested: "loopback:<id>" fails); all outputs is the option.
  if (audioMode === 'system-all') audio = 'loopbackAllDevices';
  // Undocumented in Electron's typings (Chromium device id for process loopback): Electron is pinned
  // to an exact version in package.json; re-check "only the window's audio" before any Electron upgrade.
  if (audioMode === 'window') audio = `applicationLoopback:${await pidForWindow(id)}`;
  chosen = { id, audio };
});

// "Colar" on the home screen: the sandboxed preload cannot reach the clipboard itself. Text only, capped.
ipcMain.handle('read-clipboard', async (e) => (e.senderFrame?.url.startsWith('file://') ? String(await clipboard.readText()).slice(0, 2000) : ''));

ipcMain.handle('ice-servers', () => buildIceServers());

// ---------- updates ----------
// The installed app checks GitHub Releases (latest.yml) on start, downloads in the background and
// asks the user to restart. Unsigned builds: electron-updater only checks the hash from latest.yml.
let mainWindow = null;
function setupUpdates() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // ignored the prompt? it installs next time the app closes
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = true;
    mainWindow?.webContents.send('update-ready', String(info.version));
  });
  autoUpdater.on('error', (err) => console.warn('update check failed:', err.message)); // offline etc.: just keep running
  autoUpdater.checkForUpdates().catch(() => {});
}
let updateReady = false;
// Silent installer, then relaunch. Refuse (instead of hanging) if nothing was downloaded.
ipcMain.handle('install-update', () => {
  if (!updateReady) throw new Error('no update downloaded');
  autoUpdater.quitAndInstall(true, true);
});

function createWindow() {
  const win = (mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#111113',
    icon: path.join(__dirname, 'icon.png'),
    title: 'Telão',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  }));
  win.loadFile(path.join(__dirname, 'index.html'));
  // Links (none expected) never open inside the app.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => {
  // getDisplayMedia() in the renderer gets the source the user picked in our own picker.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    const source = chosen && sources.find((s) => s.id === chosen.id);
    if (!source) return callback(null);
    callback(chosen.audio ? { video: source, audio: chosen.audio } : { video: source });
  });
  try {
    buildIceServers();
  } catch (err) {
    dialog.showErrorBox('Telão — configuração inválida', err.message);
  }
  createWindow();
  // Only real installs update themselves (forceDevUpdateConfig lets the update test run unpackaged).
  if (app.isPackaged || autoUpdater.forceDevUpdateConfig) mainWindow.webContents.once('did-finish-load', setupUpdates);
});

app.on('window-all-closed', () => app.quit());
