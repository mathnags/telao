const path = require('node:path');
const { app, BrowserWindow, desktopCapturer, ipcMain, session, dialog } = require('electron');
const { buildIceServers } = require('./ice');
const { pidForWindow } = require('./winaudio');

// .env next to the app (dev: project root; portable .exe: its folder, not the temp unpack dir). Optional.
// Packaged: own file name, since the .exe often sits in Downloads next to unrelated .env files.
const envFiles = app.isPackaged
  ? [process.env.PORTABLE_EXECUTABLE_DIR, path.dirname(process.execPath)].filter(Boolean).map((d) => path.join(d, 'telao.env'))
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

ipcMain.handle('ice-servers', () => buildIceServers());

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#0f1115',
    title: 'Telão',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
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
});

app.on('window-all-closed', () => app.quit());
