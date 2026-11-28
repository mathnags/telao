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
async function startHost(host, { audio, quality, selector, scope = 'default', mic = false }) {
  await js(host, "document.getElementById('go-host').click()");
  await until(host, `Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  if (mic) await until(host, "document.getElementById('mic').options.length > 1", 5000).catch(() => console.warn('WARNING: no microphone found, mic mix not tested'));
  await js(
    host,
    `document.querySelector('input[name="audio"][value="${audio}"]').checked = true;
     document.getElementById('quality').value = '${quality}';
     document.getElementById('output-scope').value = '${scope}';
     if (${mic}) { const m = document.getElementById('mic'); m.value = m.options[1]?.value ?? ''; m.dispatchEvent(new Event('change')); }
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
    // No update downloaded: the update banner must stay hidden (regression: display:flex beat [hidden]).
    if (await js(host, "getComputedStyle(document.getElementById('update-banner')).display !== 'none'")) throw new Error('update banner visible with no update');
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
    const isFs = "document.fullscreenElement?.id === 'stage'";
    await js(host, "document.querySelectorAll('main').forEach((m) => (m.hidden = m.id !== 'watch'))");
    host.focus();
    pressF(host);
    await until(host, isFs, 5000);
    await wait(500);
    pressF(host);
    await until(host, '!document.fullscreenElement', 5000);
    await js(host, "document.querySelectorAll('main').forEach((m) => (m.hidden = m.id !== 'home'))");
    console.log('fullscreen: F toggles on and off in the main window');

    const defaultQuality = await js(host, "document.getElementById('quality').value");
    if (defaultQuality !== 'auto') throw new Error('default quality should be auto, got ' + defaultQuality);

    // ---- phase 1: whole screen, whole-PC audio (regression: 7.1 headsets used to fail), 720p30 ----
    // SMOKE_QUALITY=auto (with SMOKE_STATS=1) checks how the auto mode ramps up instead of the 720p30 cap.
    const q1 = process.env.SMOKE_QUALITY || '720p30';
    const code = await startHost(host, { audio: 'system', quality: q1, selector: '.source[data-screen]', scope: 'all', mic: true });
    const mixed = await js(host, "(() => { const s = broadcaster.stream; window.smokeSources = s.sources; return s.getAudioTracks().length + ' audio track, mixed from ' + s.sources.length + ' sources: ' + s.sources.map((t) => t.label || t.kind).join(' + '); })()");
    if (!(await js(host, "document.getElementById('live-info').textContent.includes('todas as saídas')"))) throw new Error('all-outputs scope not applied');
    console.log('host audio:', mixed);
    const audio = await hostAudio(host);
    requireAudio('system audio', audio);
    const captured = await js(host, "(s => `${s.width}x${s.height}@${Math.round(s.frameRate)}`)(document.getElementById('preview').srcObject.getVideoTracks()[0].getSettings())");
    const [cw, ch, cf] = captured.split(/[x@]/).map(Number);
    if (q1 === '720p30' && (cw > 1280 || ch > 720 || cf > 30)) throw new Error(`720p30 preset not applied, host captures ${captured}`);
    console.log('room code:', code, '| audio:', audio, `| ${q1} capture:`, captured);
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
    if (process.env.SMOKE_STATS) {
      await wait(20000);
      const stats = await js(host, `(async () => {
        const pc = [...broadcaster.calls.values()][0].peerConnection;
        const sender = pc.getSenders().find((x) => x.track?.kind === 'video');
        const out = [];
        (await pc.getStats()).forEach((x) => x.type === 'outbound-rtp' && x.kind === 'video' &&
          out.push({ w: x.frameWidth, h: x.frameHeight, fps: x.framesPerSecond, limit: x.qualityLimitationReason, pref: sender.getParameters().degradationPreference ?? 'default' }));
        return JSON.stringify(out);
      })()`);
      console.log('after 20s host sends:', stats);
    }
    const names = await until(host, "[...document.querySelectorAll('#viewer-list li')].map(li => li.textContent).join(',')");
    if (names !== 'Smoke Tester') throw new Error(`host viewer list shows "${names}"`);
    const viewerAudio = await js(viewer, "document.getElementById('remote').srcObject.getAudioTracks().length");
    if (!viewerAudio && audio.startsWith('with')) throw new Error('host sends audio but viewer got no audio track');
    console.log('viewer receiving video:', size, '| audio tracks:', viewerAudio, '| host list:', names);

    // Negotiated SDP: H.264 preferred for video, Opus stereo at 128 kbps (game sound was muffled in mono).
    const sdp = await js(host, `(() => { const pc = [...broadcaster.calls.values()][0].peerConnection;
      const first = pc.localDescription.sdp.match(/m=video \\S+ \\S+ (\\d+)/)[1];
      const codec = pc.localDescription.sdp.match(new RegExp('a=rtpmap:' + first + ' ([^/]+)'))[1];
      return codec + '|' + /stereo=1/.test(pc.remoteDescription.sdp); })()`);
    if (sdp !== 'H264|true') throw new Error('SDP not tuned (first video codec | answer stereo): ' + sdp);
    // Diagnostics panel shows what the encoder does (second sample has a bitrate).
    await js(host, "document.getElementById('diag').open = true");
    const diag = await until(host, "(t => /Vídeo:/.test(t) && /\\d+ kbps/.test(t) && t)(document.getElementById('diag-out').textContent)", 15000);
    await js(host, "document.getElementById('diag').open = false");
    console.log('SDP: H.264 first, stereo audio | diagnostics:\n  ' + diag.replace(/\n/g, '\n  '));
    // Hiding the preview frees the host's GPU; friends keep receiving.
    const framesNow = "document.getElementById('remote').getVideoPlaybackQuality().totalVideoFrames";
    await js(host, "document.getElementById('preview-toggle').click()");
    if (!(await js(host, "document.getElementById('preview').hidden && !document.getElementById('preview').srcObject && document.getElementById('preview-toggle').textContent.includes('Mostrar')"))) throw new Error('preview not hidden');
    const f0 = await js(viewer, framesNow);
    await wait(1500);
    if ((await js(viewer, framesNow)) <= f0) throw new Error('viewer stopped receiving with the preview hidden');
    await js(host, "document.getElementById('preview-toggle').click()");
    if (!(await js(host, "!document.getElementById('preview').hidden && document.getElementById('preview').srcObject === broadcaster.stream"))) throw new Error('preview not shown again');
    console.log('preview hide/show OK, viewer kept receiving');

    // Viewers see who is watching too (collapsible panel, open by default).
    const audience = await until(viewer, "!document.getElementById('audience-panel').hidden && document.getElementById('audience-toggle').textContent.includes('(1)') && [...document.querySelectorAll('#audience-panel li')].map(li => li.textContent).join(',')");
    if (audience !== 'Smoke Tester') throw new Error('viewer audience list shows ' + audience);
    await js(viewer, "document.getElementById('audience-toggle').click()");
    if (!(await js(viewer, "document.getElementById('audience-panel').hidden && document.getElementById('audience-toggle').getAttribute('aria-expanded') === 'false'"))) throw new Error('audience panel did not collapse');
    console.log('viewer sees the audience list:', audience, '| panel collapses');

    // Switch from the whole screen to a single window while live: same room, nobody reconnects.
    const frames = "document.getElementById('remote').getVideoPlaybackQuality().totalVideoFrames";
    const viewerPeerId = await js(viewer, 'viewerPeer.id');
    await js(host, "document.getElementById('switch-source').click()");
    await until(host, "!document.getElementById('picker').hidden && document.getElementById('picker-title').textContent.includes('Trocar') && Boolean(document.querySelector('.source:not([data-screen])'))");
    await until(host, "document.getElementById('mic').value !== ''", 5000).catch(() => console.warn('WARNING: mic choice not remembered on reopen'));
    // Default output ("loopback", the 7.1 regression path) + mic, so the switched stream is a real mix.
    await js(host, "document.querySelector('input[value=system]').checked = true; document.getElementById('output-scope').value = 'default'; document.querySelector('.source:not([data-screen])').click()");
    const info = await until(host, "!document.getElementById('live').hidden && !document.getElementById('live-info').textContent.startsWith('Tela inteira') && document.getElementById('live-info').textContent");
    const phase1Leaked = await js(host, "(window.smokeSources || []).filter((t) => t.readyState !== 'ended').length");
    if (phase1Leaked) throw new Error(phase1Leaked + ' source(s) of the previous capture still live after the switch');
    const switchedMix = await js(host, "(() => { window.smokeSources = broadcaster.stream.sources; return broadcaster.stream.sources.map((t) => t.label || t.kind).join(' + '); })()");
    console.log('after switch, previous capture released; new mix:', switchedMix || '(single track)');
    const before = await js(viewer, frames);
    await wait(2000);
    const after = await js(viewer, frames);
    const still = await js(host, "document.getElementById('viewers').textContent");
    if (after <= before) throw new Error('viewer stopped receiving frames after the switch');
    // The WebRTC sender now carries the new track, and the viewer's picture takes the new source's shape.
    const senderOk = await js(host, "[...broadcaster.calls.values()][0].peerConnection.getSenders().some((s) => s.track === broadcaster.stream.getVideoTracks()[0])");
    if (!senderOk) throw new Error('sender still carries the old track');
    const hostAspect = await js(host, "(s => s.width / s.height)(broadcaster.stream.getVideoTracks()[0].getSettings())");
    const viewerAspect = await until(viewer, "(v => { const r = v.videoWidth / v.videoHeight; return Math.abs(r - " + hostAspect + ") < 0.05 * " + hostAspect + " && r.toFixed(3); })(document.getElementById('remote'))", 15000);
    if (!still.includes('1 pessoa') || (await js(viewer, 'viewerPeer.id')) !== viewerPeerId) throw new Error('viewer was dropped by the switch');
    console.log('switched live to:', info, '| viewer picture now', viewerAspect, 'aspect (host', hostAspect.toFixed(3) + '), same connection');

    await js(host, "document.getElementById('stop').click()");
    await until(viewer, "document.getElementById('watch-status').textContent.includes('terminou')", 15000);
    if (autoFs) await until(viewer, '!document.fullscreenElement', 5000);
    console.log('viewer saw end of broadcast' + (autoFs ? ' and left fullscreen' : ''));

    // The live mix (default output + mic) is released when the broadcast stops (mic light off).
    const leaked = await js(host, "(window.smokeSources || []).filter((t) => t.readyState !== 'ended').length");
    if (leaked) throw new Error(leaked + ' capture source(s) still live after stop');
    console.log('all capture sources released after stop');

    // Viewer picks where the broadcast plays (headset vs speakers).
    const sink = await js(viewer, "(async () => { const s = document.getElementById('sink'); if (s.options.length < 2) return 'no extra output'; s.value = s.options[1].value; s.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 300)); return document.getElementById('remote').sinkId === s.value ? 'sink set to ' + s.options[1].textContent : 'SINK NOT APPLIED'; })()");
    if (sink === 'SINK NOT APPLIED') throw new Error(sink);
    console.log('viewer output:', sink);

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
    const code2 = await startHost(host, { audio: 'window', quality: 'auto', selector: '.source:not([data-screen])' });
    const winAudio = await hostAudio(host);
    requireAudio('window audio', winAudio);
    const winInfo = await js(host, "document.getElementById('live-info').textContent");
    if (!winInfo.includes('Automático')) throw new Error('auto quality not shown: ' + winInfo);
    console.log('window-only audio + auto quality:', winAudio, '|', winInfo);

    // ---- phase 3: host removes a viewer from the room ----
    await js(viewer, "document.getElementById('leave').click()");
    await wait(1500);
    await js(viewer, `document.getElementById('code').value = ${JSON.stringify(code2)}; document.getElementById('start-fullscreen').checked = false; document.getElementById('join-form').requestSubmit();`, true);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 1");
    await until(viewer, "document.getElementById('watch-status').textContent === 'Assistindo'");
    await js(host, "document.querySelector('#viewer-list li .kick').click()");
    await until(viewer, "document.getElementById('watch-status').textContent.includes('removido')", 10000);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 0", 5000);
    const kickedState = await js(viewer, "[!document.getElementById('remote').srcObject, viewerPeer === null].join(',')");
    if (kickedState !== 'true,true') throw new Error('kicked viewer still holds the stream or peer: ' + kickedState);
    await wait(1500); // the late channel close must not overwrite the message
    const msg = await js(viewer, "document.getElementById('watch-status').textContent");
    if (!msg.includes('removido')) throw new Error('kick message overwritten: ' + msg);
    console.log('kick: viewer sees "' + msg + '", host list empty');

    // ---- phase 4: a viewer whose app dies (no "Sair") leaves the host list (regression from 0.5) ----
    await js(viewer, "document.getElementById('leave').click()");
    await wait(500);
    await js(viewer, `document.getElementById('code').value = ${JSON.stringify(code2)}; document.getElementById('join-form').requestSubmit();`, true);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 1");
    await until(viewer, "document.getElementById('watch-status').textContent === 'Assistindo'");
    const t0 = Date.now();
    viewer.webContents.forcefullyCrashRenderer();
    await until(host, "document.querySelectorAll('#viewer-list li').length === 0", 20000);
    console.log('crashed viewer left the host list after', ((Date.now() - t0) / 1000).toFixed(1) + 's');
    await js(host, "document.getElementById('stop').click()");

    console.log('SMOKE OK');
    app.exit(0);
  } catch (err) {
    console.error('SMOKE FAILED:', err.message);
    if (viewerLog.length) console.error('viewer console:\n  ' + viewerLog.join('\n  '));
    app.exit(1);
  }
});
