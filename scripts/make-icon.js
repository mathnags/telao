// Renders src/icon.svg to src/icon.png (512 px), used by the window and by electron-builder.
// Run after editing the SVG: npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'src', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const png = await win.webContents.executeJavaScript(`new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      c.getContext('2d').drawImage(img, 0, 0, 512, 512);
      ok(c.toDataURL('image/png'));
    };
    img.onerror = fail;
    img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
  })`);
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'icon.png'), Buffer.from(png.split(',')[1], 'base64'));
  app.quit();
});
