// End-to-end smoke test: one window broadcasts the first screen, a second window watches it
// through the real PeerJS signaling server + WebRTC. Run: npm run smoke (needs internet).
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
require('../src/main');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(win, expr, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) {
    const v = await win.webContents.executeJavaScript(expr);
    if (v) return v;
  }
  throw new Error(`timeout waiting for: ${expr}`);
}

app.whenReady().then(async () => {
  try {
    await wait(500);
    const [host] = BrowserWindow.getAllWindows();
    await until(host, "document.readyState === 'complete'");
    const viewer = new BrowserWindow({
      webPreferences: { preload: path.join(__dirname, '../src/preload.js'), contextIsolation: true, sandbox: true },
    });
    await viewer.loadFile(path.join(__dirname, '../src/index.html'));

    await host.webContents.executeJavaScript("document.getElementById('go-host').click()");
    const pick = "document.querySelector('.source[data-screen]') || document.querySelector('.source')";
    await until(host, `Boolean(${pick})`);
    // "Incluir o som do PC" on: must capture system audio (regression: 7.1 headsets used to fail).
    // SMOKE_ALLOW_NO_AUDIO=1 accepts the video-only fallback on machines without an audio output.
    await host.webContents.executeJavaScript(`document.getElementById('with-audio').checked = true; (${pick}).click()`);
    const code = await until(host, "document.getElementById('room-code').textContent");
    const audio = await host.webContents.executeJavaScript(
      "document.getElementById('preview').srcObject.getAudioTracks().length ? 'with system audio' : (document.getElementById('live-error').textContent.includes('só com vídeo') ? 'video-only fallback (warning shown)' : 'NO AUDIO AND NO WARNING')",
    );
    if (audio.startsWith('NO') || (audio.startsWith('video-only') && !process.env.SMOKE_ALLOW_NO_AUDIO)) throw new Error('audio option: ' + audio);
    console.log('room code:', code, '| audio:', audio);
    await wait(1500); // let the host register its id with the signaling server

    // userGesture=true: fullscreen needs a user activation, like the real click on "Assistir".
    await viewer.webContents.executeJavaScript(
      `document.getElementById('code').value = ${JSON.stringify(code.toUpperCase())};
       document.getElementById('start-fullscreen').checked = true;
       document.getElementById('join-form').requestSubmit();`,
      true,
    );
    const size = await until(viewer, "(v => v.videoWidth && `${v.videoWidth}x${v.videoHeight}`)(document.getElementById('remote'))");
    const isFs = "document.fullscreenElement?.id === 'remote'";
    await until(viewer, isFs, 5000);
    const pressF = () => {
      viewer.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F' });
      viewer.webContents.sendInputEvent({ type: 'char', keyCode: 'f' });
      viewer.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F' });
    };
    viewer.focus();
    pressF();
    await until(viewer, `!(${isFs})`, 5000);
    await wait(500);
    pressF();
    await until(viewer, isFs, 5000);
    console.log('fullscreen: opens with checkbox, F toggles off and on');
    const viewers = await until(host, "document.getElementById('viewers').textContent.includes('1 pessoa') && document.getElementById('viewers').textContent");
    const viewerAudio = await viewer.webContents.executeJavaScript("document.getElementById('remote').srcObject.getAudioTracks().length");
    if (audio.startsWith('with') && !viewerAudio) throw new Error('host sends audio but viewer got no audio track');
    console.log('viewer receiving video:', size, '| audio tracks:', viewerAudio, '| host shows:', viewers);
    await wait(8000); // WebRTC starts low and ramps up as bandwidth estimation settles
    const later = await viewer.webContents.executeJavaScript("(v => `${v.videoWidth}x${v.videoHeight}`)(document.getElementById('remote'))");
    const captured = await host.webContents.executeJavaScript("(s => `${s.width}x${s.height}@${s.frameRate}`)(document.getElementById('preview').srcObject.getVideoTracks()[0].getSettings())");
    console.log('after 8s viewer gets:', later, '| host captures:', captured);
    if (process.env.SMOKE_STATS) {
      await wait(12000);
      const stats = await host.webContents.executeJavaScript(`(async () => {
        const call = [...broadcaster.calls.values()][0];
        const out = [];
        (await call.peerConnection.getStats()).forEach((s) => s.type === 'outbound-rtp' && s.kind === 'video' &&
          out.push({ w: s.frameWidth, h: s.frameHeight, fps: s.framesPerSecond, limit: s.qualityLimitationReason, kbps: Math.round(s.targetBitrate / 1000) }));
        return JSON.stringify(out);
      })()`);
      console.log('after 20s host sends:', stats);
    }

    await host.webContents.executeJavaScript("document.getElementById('stop').click()");
    await until(viewer, "document.getElementById('watch-status').textContent.includes('terminou')", 15000);
    await until(viewer, '!document.fullscreenElement', 5000);
    console.log('viewer saw end of broadcast and left fullscreen');
    console.log('SMOKE OK');
    app.exit(0);
  } catch (err) {
    console.error('SMOKE FAILED:', err.message);
    app.exit(1);
  }
});
