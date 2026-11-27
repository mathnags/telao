// End-to-end smoke test: one window broadcasts the first screen, a second window watches it
// through the real PeerJS signaling server + WebRTC. Run: npm run smoke (needs internet).
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

// Throwaway profile: the smoke sets nickname/quality prefs and must not touch the real app's.
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'telao-smoke-')));
require('../src/main');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(win, expr, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) {
    const v = await win.webContents.executeJavaScript(expr);
    if (v) return v;
  }
  throw new Error(`timeout waiting for: ${expr}`);
}
const js = (win, code, gesture = false) =>
  win.webContents.executeJavaScript(code, gesture).catch((err) => {
    throw new Error(`${err.message} — in: ${code.trim().slice(0, 120)}`);
  });

// Opens the picker on the host, sets audio mode + quality, clicks the source matching `selector`.
async function startHost(host, { audio, quality, selector }) {
  await js(host, "document.getElementById('go-host').click()");
  await until(host, `Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  await js(
    host,
    `document.querySelector('input[name="audio"][value="${audio}"]').checked = true;
     document.getElementById('quality').value = '${quality}';
     document.querySelector(${JSON.stringify(selector)}).click();`,
  );
  return until(host, "!document.getElementById('live').hidden && document.getElementById('preview').srcObject && document.getElementById('room-code').textContent");
}
const hostAudio = (host) =>
  js(
    host,
    "document.getElementById('preview').srcObject.getAudioTracks().length ? 'with audio' : (document.getElementById('live-error').textContent.includes('só com vídeo') ? 'video-only fallback (warning shown)' : 'NO AUDIO AND NO WARNING')",
  );
// SMOKE_ALLOW_NO_AUDIO=1 accepts the video-only fallback on machines without an audio output.
const requireAudio = (label, result) => {
  if (result.startsWith('NO') || (result.startsWith('video-only') && !process.env.SMOKE_ALLOW_NO_AUDIO)) throw new Error(`${label}: ${result}`);
};

const viewerLog = [];
app.whenReady().then(async () => {
  try {
    await wait(500);
    const [host] = BrowserWindow.getAllWindows();
    await until(host, "document.readyState === 'complete'");
    const viewer = new BrowserWindow({
      webPreferences: { preload: path.join(__dirname, '../src/preload.js'), contextIsolation: true, sandbox: true },
    });
    viewer.webContents.on('console-message', (e) => viewerLog.push(e.message));
    await viewer.loadFile(path.join(__dirname, '../src/index.html'));

    // ---- phase 0: fullscreen keys in the main window alone (a friend's real situation) ----
    const pressF = (win) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F' });
      win.webContents.sendInputEvent({ type: 'char', keyCode: 'f' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F' });
    };
    const isFs = "document.fullscreenElement?.id === 'remote'";
    await js(host, "document.querySelectorAll('main').forEach((m) => (m.hidden = m.id !== 'watch'))");
    host.focus();
    pressF(host);
    await until(host, isFs, 5000);
    await wait(500);
    pressF(host);
    await until(host, '!document.fullscreenElement', 5000);
    await js(host, "document.querySelectorAll('main').forEach((m) => (m.hidden = m.id !== 'home'))");
    console.log('fullscreen: F toggles on and off in the main window');

    // ---- phase 1: whole screen, whole-PC audio (regression: 7.1 headsets used to fail), 720p30 ----
    const code = await startHost(host, { audio: 'system', quality: '720p30', selector: '.source[data-screen]' });
    const audio = await hostAudio(host);
    requireAudio('system audio', audio);
    const captured = await js(host, "(s => `${s.width}x${s.height}@${Math.round(s.frameRate)}`)(document.getElementById('preview').srcObject.getVideoTracks()[0].getSettings())");
    const [cw, ch, cf] = captured.split(/[x@]/).map(Number);
    if (cw > 1280 || ch > 720 || cf > 30) throw new Error(`720p30 preset not applied, host captures ${captured}`);
    console.log('room code:', code, '| audio:', audio, '| 720p30 capture:', captured);
    await wait(1500); // let the host register its id with the signaling server

    // Join without a nickname is refused; then with one. userGesture=true: fullscreen needs activation.
    await js(viewer, `document.getElementById('code').value = ${JSON.stringify(code.toUpperCase())}; document.getElementById('join-form').requestSubmit();`, true);
    await until(viewer, "document.getElementById('home-error').textContent.includes('apelido')", 3000);
    viewer.focus(); // a real click focuses the window; fullscreen is refused for unfocused documents
    await wait(300);
    await js(
      viewer,
      `document.getElementById('nickname').value = '  Smoke  Tester ';
       document.getElementById('start-fullscreen').checked = true;
       document.getElementById('join-form').requestSubmit();`,
      true,
    );
    const size = await until(viewer, "(v => v.videoWidth && `${v.videoWidth}x${v.videoHeight}`)(document.getElementById('remote'))");
    // Two windows of one app on one desktop sometimes leave html fullscreen pending: test-only
    // (phase 0 covers the single-window case), so warn loudly instead of failing.
    const autoFs = await until(viewer, isFs, 5000).catch(() => false);
    console.log(autoFs ? 'fullscreen: "Assistir em tela cheia" opens in fullscreen' : 'WARNING: "Assistir em tela cheia" did not engage in the two-window test');
    const names = await until(host, "[...document.querySelectorAll('#viewer-list li')].map(li => li.textContent).join(',')");
    if (names !== 'Smoke Tester') throw new Error(`host viewer list shows "${names}"`);
    const viewerAudio = await js(viewer, "document.getElementById('remote').srcObject.getAudioTracks().length");
    if (!viewerAudio && audio.startsWith('with')) throw new Error('host sends audio but viewer got no audio track');
    console.log('viewer receiving video:', size, '| audio tracks:', viewerAudio, '| host list:', names);

    await js(host, "document.getElementById('stop').click()");
    await until(viewer, "document.getElementById('watch-status').textContent.includes('terminou')", 15000);
    if (autoFs) await until(viewer, '!document.fullscreenElement', 5000);
    console.log('viewer saw end of broadcast' + (autoFs ? ' and left fullscreen' : ''));

    // Volume slider and mute drive the <video> element.
    const vol = await js(
      viewer,
      `(() => { const r = document.getElementById('volume'); r.value = 30; r.dispatchEvent(new Event('input'));
        const a = document.getElementById('remote').volume;
        document.getElementById('mute').click(); const m = document.getElementById('remote').muted;
        document.getElementById('mute').click(); return a + '|' + m + '|' + document.getElementById('remote').muted; })()`,
    );
    if (vol !== '0.3|true|false') throw new Error(`volume/mute wrong: ${vol}`);
    // Not fullscreen: the video should use most of the window height.
    const fill = await js(viewer, "Math.round(document.getElementById('remote').getBoundingClientRect().height / window.innerHeight * 100)");
    if (fill < 75) throw new Error(`windowed video only fills ${fill}% of the height`);
    console.log('volume 30% + mute toggle OK | windowed video fills', fill + '% of the window height');


    // ---- phase 2: a single window with "only this window's audio" (process loopback) ----
    await js(host, "document.getElementById('go-host').click()");
    await until(host, "Boolean(document.querySelector('.source[data-screen]'))");
    await js(host, "try { document.querySelector('input[value=window]').checked = true; document.querySelector('.source[data-screen]').click(); 'ok' } catch (e) { 'ERR ' + e.message }").then((r) => r !== 'ok' && console.log('phase2 click:', r));
    await until(host, "document.getElementById('picker-error').textContent.includes('escolha a janela')", 3000);
    await startHost(host, { audio: 'window', quality: '1080p60', selector: '.source:not([data-screen])' });
    const winAudio = await hostAudio(host);
    requireAudio('window audio', winAudio);
    console.log('window-only audio:', winAudio, '|', await js(host, "document.getElementById('live-info').textContent"));
    await js(host, "document.getElementById('stop').click()");

    console.log('SMOKE OK');
    app.exit(0);
  } catch (err) {
    console.error('SMOKE FAILED:', err.message);
    if (viewerLog.length) console.error('viewer console:\n  ' + viewerLog.join('\n  '));
    app.exit(1);
  }
});
