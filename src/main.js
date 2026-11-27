const path = require('node:path');
const { app, BrowserWindow, desktopCapturer, ipcMain, session, dialog } = require('electron');
const { buildIceServers } = require('./ice');

// .env next to the app (dev: project root; packaged: next to the .exe). Optional.
for (const dir of [process.cwd(), path.dirname(process.execPath)]) {
  try {
    process.loadEnvFile(path.join(dir, '.env'));
    break;
  } catch {
    // no .env here: STUN-only is the default
  }
}

let sources = [];
let chosen = null; // { id, audio }

ipcMain.handle('list-sources', async () => {
  sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  return sources.map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL(), screen: s.id.startsWith('screen:') }));
});

ipcMain.handle('choose-source', (_e, id, audio) => {
  if (!sources.some((s) => s.id === id)) throw new Error('unknown source');
  chosen = { id, audio: Boolean(audio) };
});

ipcMain.handle('ice-servers', () => buildIceServers());

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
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
    callback(chosen.audio ? { video: source, audio: 'loopback' } : { video: source });
  });
  try {
    buildIceServers();
  } catch (err) {
    dialog.showErrorBox('Telão — configuração inválida', err.message);
  }
  createWindow();
});

app.on('window-all-closed', () => app.quit());
