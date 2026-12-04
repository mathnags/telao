// End-to-end smoke test: one window broadcasts the first screen, a second window watches it
// through the real PeerJS signaling server + WebRTC. Run: npm run smoke (needs internet).
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

// Smoke only (never in src/main.js): a fake camera. Electron grants the permission itself (no handler in main.js).
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
// Not use-fake-ui-for-media-stream: it makes Chromium skip Electron's display-media handler, so the picked window is ignored.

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

// Creates a room from the home screen; resolves with the room code once the room list arrived.
async function createRoom(win, name) {
  await js(win, `document.getElementById('nickname').value = ${JSON.stringify(name)}; document.getElementById('create-room').click();`);
  await until(win, "document.getElementById('watch-status').textContent === 'Na sala'", 20000);
  return js(win, "document.getElementById('room-code').textContent");
}
// Joins a room by code (fullscreen pref off) and waits until the room list arrived.
async function joinRoom(win, name, code) {
  await js(win, `document.getElementById('nickname').value = ${JSON.stringify(name)}; document.getElementById('code').value = ${JSON.stringify(code)};
    document.getElementById('join-form').requestSubmit();`, true);
  await until(win, "/^(Na sala|Assistindo)/.test(document.getElementById('watch-status').textContent)", 20000);
}
// Leaving while sharing to someone (and removing a member) asks first: click, wait out the double-click guard, click again.
const clickTwice = async (win, selector) => {
  await js(win, `document.querySelector(${JSON.stringify(selector)}).click()`);
  await wait(500);
  await js(win, `document.querySelector(${JSON.stringify(selector)}).click()`);
};
const memberNames = (win) => js(win, "[...document.querySelectorAll('#audience-panel li')].map((li) => li.querySelector('span').textContent).join(',')");
const newWindow = async (log) => {
  const win = new BrowserWindow({ webPreferences: { preload: path.join(__dirname, '../src/preload.js'), contextIsolation: true, sandbox: true } });
  if (log) win.webContents.on('console-message', (e) => log.push(e.message));
  await win.loadFile(path.join(__dirname, '../src/index.html'));
  return win;
};

// In a room: opens the picker, sets audio mode + quality, clicks the source matching `selector`.
async function startHost(host, { audio, quality, selector, scope = 'default', mic = false }) {
  await js(host, "(() => { const b = document.getElementById('invite-share'); (b && b.offsetParent ? b : document.getElementById('share-start')).click(); })()");
  await until(host, `Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  // Sound and quality are two buttons, each with its own popover and a one-line summary.
  const pops = await js(host, `(() => { const open = (t, p) => { document.getElementById(t).click(); const v = !document.getElementById(p).hidden; document.getElementById(t).click(); return v; };
    return [open('audio-toggle', 'audio-pop'), open('quality-toggle', 'quality-pop'), Boolean(document.querySelector('#audio-pop #mic, #audio-pop input[name=audio]')), Boolean(document.querySelector('#quality-pop #quality')), document.getElementById('audio-pop').hidden && document.getElementById('quality-pop').hidden].join(); })()`);
  if (pops !== 'true,true,true,true,true') throw new Error('picker sound/quality popovers wrong: ' + pops);
  if (mic) await until(host, "document.getElementById('mic').options.length > 1", 5000).catch(() => console.warn('WARNING: no microphone found, mic mix not tested'));
  await js(
    host,
    `document.querySelector('input[name="audio"][value="${audio}"]').checked = true;
     document.getElementById('quality').value = '${quality}';
     document.getElementById('output-scope').value = '${scope}';
     if (${mic}) { const m = document.getElementById('mic'); m.value = m.options[1]?.value ?? ''; m.dispatchEvent(new Event('change')); }
     document.getElementById('quality').dispatchEvent(new Event('change'));
     document.querySelector(${JSON.stringify(selector)}).click();`,
  );
  const summary = await js(host, "document.getElementById('audio-summary').textContent + '|' + document.getElementById('quality-summary').textContent");
  if (quality !== 'auto' && !/^\d+p · \d+ fps$/.test(summary.split('|')[1])) throw new Error('quality summary wrong: ' + summary);
  // A card click only selects: the picker stays until "Compartilhar tela".
  await wait(400);
  const held = await js(host, "!document.getElementById('picker').hidden && !document.getElementById('share-confirm').disabled && document.querySelectorAll('.source[aria-pressed=true]').length === 1");
  if (!held) throw new Error('selecting a source should not start sharing');
  // Enter on a focused card that is NOT the selected one must not share the selected one (the native click only selects it).
  const enterOnOther = await js(host, "(() => { const c = document.querySelector('.source[aria-pressed=true]').cloneNode(true); c.setAttribute('aria-pressed', 'false'); document.getElementById('sources').append(c); const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); c.dispatchEvent(ev); c.remove(); return !ev.defaultPrevented && document.getElementById('share-confirm').getAttribute('aria-busy') !== 'true'; })()");
  if (!enterOnOther) throw new Error('Enter on an unselected card must not share the selected one');
  await js(host, "document.getElementById('share-confirm').click()");
  return until(host, "!document.getElementById('live').hidden && broadcaster && document.getElementById('room-code').textContent");
}
const hostAudio = (host) =>
  js(
    host,
    "broadcaster.stream.getAudioTracks().length ? 'with audio' : (document.getElementById('live-error').textContent.includes('só com vídeo') ? 'video-only fallback (warning shown)' : 'NO AUDIO AND NO WARNING')",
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
    const viewer = await newWindow(viewerLog);

    // ---- phase 0: fullscreen keys in the main window alone (a friend's real situation) ----
    const pressF = (win) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F' });
      win.webContents.sendInputEvent({ type: 'char', keyCode: 'f' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F' });
    };
    const isFs = "document.fullscreenElement?.id === 'stage'";
    await js(host, "document.querySelectorAll('main').forEach((m) => (m.hidden = m.id !== 'room'))");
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
    const code = await createRoom(host, 'Host');
    // Alone in a room with nobody sharing, the stage invites: the code to send plus "Compartilhar minha tela".
    if (await js(host, "document.getElementById('stage-empty').hidden || document.getElementById('stage-invite').hidden || document.getElementById('invite-code').textContent !== document.getElementById('room-code').textContent")) throw new Error('empty room does not show the invite with the code');
    if (!(await js(host, "document.getElementById('invite-open').offsetParent !== null && !document.getElementById('room-code').offsetParent"))) throw new Error('"Convidar" missing from the bar, or #room-code visible');
    await js(host, "document.getElementById('invite-open').click()");
    if (!(await js(host, "!document.getElementById('invite-pop').hidden && document.getElementById('invite-pop-code').textContent === document.getElementById('room-code').textContent"))) throw new Error('"Convidar" does not show the code');
    await js(host, "document.getElementById('invite-open').click()");
    await js(host, "document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true }))");
    if (!(await js(host, "!document.getElementById('keys-sheet').hidden"))) throw new Error('? did not open the shortcut sheet');
    await js(host, "document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true }))");
    if (!(await js(host, "document.getElementById('keys-sheet').hidden"))) throw new Error('? did not close the shortcut sheet');
    console.log('room created:', code, '| empty room shows the invite with the code | "Convidar" and the ? sheet work');
    await startHost(host, { audio: 'system', quality: q1, selector: '.source[data-screen]', scope: 'all', mic: true });
    const mixed = await js(host, "(() => { const s = broadcaster.stream; window.smokeSources = s.sources; return s.getAudioTracks().length + ' audio track, mixed from ' + s.sources.length + ' sources: ' + s.sources.map((t) => t.label || t.kind).join(' + '); })()");
    if (!(await js(host, "document.getElementById('live-info').textContent.includes('todas as saídas')"))) throw new Error('all-outputs scope not applied');
    console.log('host audio:', mixed);
    const audio = await hostAudio(host);
    requireAudio('system audio', audio);
    const captured = await js(host, "(s => `${s.width}x${s.height}@${Math.round(s.frameRate)}`)(broadcaster.stream.getVideoTracks()[0].getSettings())");
    const [cw, ch, cf] = captured.split(/[x@]/).map(Number);
    if (q1 === '720p30' && (cw > 1280 || ch > 720 || cf > 30)) throw new Error(`720p30 preset not applied, host captures ${captured}`);
    console.log('room code:', code, '| audio:', audio, `| ${q1} capture:`, captured);
    await wait(1500); // let the host register its id with the signaling server

    // Join without a nickname is refused; then with one.
    await js(viewer, `document.getElementById('code').value = ${JSON.stringify(code.toUpperCase())}; document.getElementById('join-form').requestSubmit();`, true);
    await until(viewer, "document.getElementById('nickname-error').textContent.includes('apelido')", 3000);
    await js(viewer, "document.getElementById('nickname').value = '  Smoke  Tester '; document.getElementById('join-form').requestSubmit();", true);
    const size = await until(viewer, "(v => v.videoWidth && `${v.videoWidth}x${v.videoHeight}`)(document.getElementById('remote'))");
    // Joining never starts in fullscreen (the founder removed that option): F, the button or a double-click do it.
    if (await js(viewer, 'Boolean(document.fullscreenElement)')) throw new Error('joining started in fullscreen');
    console.log('fullscreen: joining opens the room windowed');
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
    // "Desempenho" in the bar: the sender sees only "Sua transmissão"; "no ar" no longer carries the diagnostics.
    const perfHost = await js(host, "document.getElementById('perf-toggle').click(), [!document.getElementById('perf-pop').hidden, !document.getElementById('diag').hidden, document.getElementById('perf-link').hidden, document.getElementById('perf-empty').hidden, !document.getElementById('live-pop').contains(document.getElementById('diag-out'))].join()"); // opening the popover starts the stats
    if (perfHost !== 'true,true,true,true,true') throw new Error('performance popover (host) wrong: ' + perfHost);
    const diag = await until(host, "(t => /Vídeo:/.test(t) && /\\d+ kbps/.test(t) && t)(diagDetails)", 15000);
    const plainLine = await js(host, "document.getElementById('diag-out').textContent");
    if (/fps|kbps|limitado|H264/.test(plainLine.replace(/ · tente 720p( ou 30 fps)?/, '')) || !/^(Boa|Poucos quadros|Processador|Internet|Qualidade)/.test(plainLine)) throw new Error('diagnostics line is not plain: ' + plainLine);
    if (/limitado por: nada|no\(a\)/.test(diag)) throw new Error('diagnostic details still have the old wording');
    await js(host, "document.getElementById('perf-toggle').click()");
    // Real codec on the wire: must be H.264 when this PC can send it; hardware encoder is only logged.
    const enc = JSON.parse(await js(host, `(async () => {
      const pc = [...broadcaster.calls.values()][0].peerConnection;
      const r = await pc.getStats(); let o;
      r.forEach((x) => { if (x.type === 'outbound-rtp' && x.kind === 'video') o = { codec: r.get(x.codecId)?.mimeType, impl: x.encoderImplementation, hw: x.powerEfficientEncoder }; });
      o.canH264 = RTCRtpSender.getCapabilities('video').codecs.some((c) => /h264/i.test(c.mimeType));
      return JSON.stringify(o);
    })()`));
    console.log(`video encoder: ${enc.codec} | encoderImplementation=${enc.impl} | powerEfficientEncoder=${enc.hw}`);
    if (enc.canH264 && !/h264/i.test(enc.codec)) throw new Error('H.264 is available but video is sent as ' + enc.codec);
    console.log('SDP: H.264 first, stereo audio | diagnostics:\n  ' + diag.replace(/\n/g, '\n  '));
    // Hiding the preview frees the host's GPU; friends keep receiving.
    const framesNow = "document.getElementById('remote').getVideoPlaybackQuality().totalVideoFrames";
    const startedHidden = await js(host, "document.getElementById('preview').hidden");
    if (!startedHidden) throw new Error('a shared whole screen should start with the preview hidden (tunnel effect)');
    // One line on the stage says the preview is hidden (it replaced the separate #self-hint).
    if (!(await js(host, "document.getElementById('self-state').offsetParent !== null && document.getElementById('self-state').textContent.includes('escondida')"))) throw new Error('no line about the hidden preview');
    await js(host, "document.getElementById('preview-toggle').click()");
    if (!(await js(host, "!document.getElementById('preview').hidden && document.getElementById('preview').srcObject === broadcaster.stream"))) throw new Error('preview not shown');
    await js(host, "document.getElementById('preview-toggle').click()");
    if (!(await js(host, "document.getElementById('preview').hidden && !document.getElementById('preview').srcObject && document.getElementById('preview-toggle').textContent.includes('Mostrar')"))) throw new Error('preview not hidden');
    const f0 = await js(viewer, framesNow);
    await wait(1500);
    if ((await js(viewer, framesNow)) <= f0) throw new Error('viewer stopped receiving with the preview hidden');
    await js(host, "document.getElementById('preview-toggle').click()");
    if (!(await js(host, "!document.getElementById('preview').hidden && document.getElementById('preview').srcObject === broadcaster.stream"))) throw new Error('preview not shown again');
    console.log('preview hide/show OK, viewer kept receiving');
    // One notice queue: a warning (with its own fix) hides the quick message and the tip; closing it brings the message back.
    const queueState = await js(host, `(() => { toast('Mensagem rápida'); setLiveError('Aviso de teste', { warn: true, fix: 'mic' });
      const shown = () => ['live-notice', 'toast', 'first-tip'].filter((id) => !document.getElementById(id).hidden).join('+');
      const a = shown() + ':' + document.getElementById('live-notice-action').textContent; setLiveError(''); const b = shown(); queue.toast = false; syncNotices(); return a + '|' + b + '|' + shown(); })()`);
    if (queueState !== 'live-notice:Escolher microfone|toast|') throw new Error('notice queue wrong: ' + queueState);
    if (await js(host, "(() => { queue.toast = true; localStorage.removeItem('telao.tip'); firstTip('host'); const shown = !document.getElementById('first-tip').hidden || queue.tip; queue.toast = false; queue.tip = false; syncNotices(); localStorage.removeItem('telao.tip'); return shown; })()")) throw new Error('first tip shown while a toast is active');
    console.log('notice queue: a warning wins over a quick message, and its button is "Escolher microfone"');

    // Everyone sees who is in the room (collapsible panel, open by default) and who is sharing.
    const audience = await until(viewer, "document.getElementById('audience-toggle').textContent.includes('(2)') && [...document.querySelectorAll('#audience-panel li')].map(li => li.textContent).join(',')");
    if (audience !== 'Host · anfitrião · ao vivo,Smoke Tester (você)') throw new Error('viewer room list shows ' + audience);
    // Watching a friend (theater): the panel starts folded; the button opens it, and the next click folds it again.
    if (!(await js(viewer, "document.getElementById('audience-panel').hidden && document.getElementById('audience-toggle').getAttribute('aria-expanded') === 'false'"))) throw new Error('audience panel should start folded while watching');
    await js(viewer, "document.getElementById('audience-toggle').click()");
    if (!(await js(viewer, "!document.getElementById('audience-panel').hidden"))) throw new Error('audience panel did not open');
    const chips = await js(viewer, "[...document.querySelectorAll('#sharer-list .chip')].map((c) => c.childNodes[0].textContent + '|' + c.querySelector('.chip-key')?.textContent + ':' + c.getAttribute('aria-pressed')).join(',')");
    const hostLabel = await js(host, 'broadcaster.label');
    if (chips !== `Host · ${hostLabel}|1:true`) throw new Error('viewer sharer chips: ' + chips);
    if (!(await js(viewer, "document.getElementById('watch-status').textContent === 'Assistindo Host'"))) throw new Error('viewer status is not "Assistindo Host"');
    await js(viewer, "document.getElementById('audience-toggle').click()");
    if (!(await js(viewer, "document.getElementById('audience-panel').hidden && document.getElementById('audience-toggle').getAttribute('aria-expanded') === 'false'"))) throw new Error('audience panel did not collapse');
    console.log('viewer sees the audience list:', audience, '| panel collapses');

    // Switch from the whole screen to a single window while live: same room, nobody reconnects.
    const frames = "document.getElementById('remote').getVideoPlaybackQuality().totalVideoFrames";
    const viewerPeerId = await js(viewer, 'room.watching.conn.connectionId');
    await js(host, "document.getElementById('switch-source').click()");
    await until(host, "!document.getElementById('picker').hidden && document.getElementById('picker-title').textContent.includes('Trocar') && Boolean(document.querySelector('.source:not([data-screen])'))");
    await until(host, "document.getElementById('mic').value !== ''", 5000).catch(() => console.warn('WARNING: mic choice not remembered on reopen'));
    // Default output ("loopback", the 7.1 regression path) + mic, so the switched stream is a real mix.
    await js(host, "document.querySelector('input[value=system]').checked = true; document.getElementById('output-scope').value = 'default'; document.querySelector('.source:not([data-screen])').click(); document.getElementById('share-confirm').click()");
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
    if (!still.includes('1 pessoa') || (await js(viewer, 'room.watching.conn.connectionId')) !== viewerPeerId) throw new Error('viewer was dropped by the switch');
    const newLabel = await js(host, 'broadcaster.label');
    if (newLabel === hostLabel) throw new Error('the window should be labelled differently from the screen');
    const label = await until(viewer, `(t => t === 'Host · ' + ${JSON.stringify(newLabel)} && t)(document.querySelector('#sharer-list .chip')?.childNodes[0].textContent)`, 10000);
    console.log('viewer chip follows the new source:', label);
    console.log('switched live to:', info, '| viewer picture now', viewerAspect, 'aspect (host', hostAspect.toFixed(3) + '), same connection');

    // Viewer: playout cushion on every receiver, and the "Conexão" line fills in with measured numbers.
    const targets = await js(viewer, "room.watching.call.peerConnection.getReceivers().map((r) => r.track.kind + ':' + r.jitterBufferTarget).join(' ')");
    if (!/video:1[12]\d/.test(targets) || !/audio:1[12]\d/.test(targets)) throw new Error('jitterBufferTarget not ~120 on every receiver: ' + targets);
    await until(viewer, "/\\d+p/.test(document.getElementById('link-out').textContent) && !document.getElementById('link-copy').disabled", 20000);
    console.log('viewer jitterBufferTarget:', targets, '| link line:', JSON.stringify(await js(viewer, "document.getElementById('link-out').textContent")));
    console.log('viewer link details:\n' +(await js(viewer, 'linkText')));
    if (await js(viewer, "!room.watching.linkTimer")) throw new Error('link stats timer not running while watching');
    await js(viewer, "document.getElementById('perf-toggle').click()");
    const perfViewer = await js(viewer, "[!document.getElementById('perf-pop').hidden, !document.getElementById('perf-link').hidden, document.getElementById('diag').hidden, document.getElementById('perf-empty').hidden, !document.getElementById('sound-pop').contains(document.getElementById('link-out'))].join()");
    await js(viewer, "document.getElementById('perf-toggle').click()");
    if (perfViewer !== 'true,true,true,true,true') throw new Error('performance popover (viewer) wrong: ' + perfViewer);

    // Stop sharing: the room stays open, the viewer is told nobody is sharing.
    await clickTwice(host, '#stop'); // someone is watching, so it asks first ("Parar para 1 pessoa?")
    await until(viewer, "!document.getElementById('stage-empty').hidden && document.getElementById('stage-empty').textContent.includes('Ninguém está compartilhando') && document.getElementById('watch-status').textContent === 'Na sala' && !document.querySelector('#sharer-list .chip')", 15000);
    if (!(await js(host, "!document.getElementById('room').hidden && document.getElementById('live').hidden && !document.getElementById('share-start').hidden"))) throw new Error('host did not stay in the room after stopping');
    // (already left fullscreen above)
    console.log('sharing stopped: room still open on both sides, viewer sees "nobody is sharing"');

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
    if (fill < 65) throw new Error(`windowed video only fills ${fill}% of the height`);
    console.log('volume 30% + mute toggle OK | windowed video fills', fill + '% of the window height');


    // ---- phase 2: a single window with "only this window's audio" (process loopback) ----
    await js(host, "(() => { const b = document.getElementById('invite-share'); (b && b.offsetParent ? b : document.getElementById('share-start')).click(); })()");
    await until(host, "Boolean(document.querySelector('.source[data-screen]'))");
    await js(host, "try { document.querySelector('input[value=window]').checked = true; document.querySelector('.source[data-screen]').click(); document.getElementById('share-confirm').click(); 'ok' } catch (e) { 'ERR ' + e.message }").then((r) => r !== 'ok' && console.log('phase2 click:', r));
    // Whole screen + "only the window's sound" cannot be shared: the footer says why and offers the PC sound.
    await until(host, "document.getElementById('share-confirm').disabled && document.getElementById('picked-name').textContent.includes('tela inteira') && !document.getElementById('use-system-sound').hidden && !document.getElementById('picker-error').textContent", 3000);
    // Share the viewer's own window, not whatever else is open on this PC.
    viewer.setTitle('Smoke Viewer');
    await startHost(host, { audio: 'window', quality: 'auto', selector: '.source[title="Smoke Viewer"]' });
    await until(viewer, "document.getElementById('watch-status').textContent === 'Assistindo Host'", 15000);
    const winAudio = await hostAudio(host);
    requireAudio('window audio', winAudio);
    const winInfo = await js(host, "document.getElementById('live-info').textContent");
    if (!winInfo.includes('Automático')) throw new Error('auto quality not shown: ' + winInfo);
    console.log('window-only audio + auto quality:', winAudio, '|', winInfo);

    // ---- phase 3: the room host removes someone from the room ----
    await js(viewer, "document.getElementById('leave').click()");
    await wait(1000);
    await joinRoom(viewer, 'Smoke Tester', code);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 1 && document.querySelectorAll('#audience-panel li .kick').length === 1");
    if (await js(viewer, "document.querySelectorAll('#audience-panel .kick').length")) throw new Error('a non-host sees kick buttons');
    await clickTwice(host, '#audience-panel li .kick');
    await until(viewer, "document.getElementById('watch-status').textContent.includes('removido')", 10000);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 0 && document.querySelectorAll('#audience-panel li').length === 1", 5000);
    const kickedState = await js(viewer, "[!document.getElementById('remote').srcObject, room === null].join(',')");
    if (kickedState !== 'true,true') throw new Error('kicked viewer still holds the stream or room: ' + kickedState);
    await wait(1500); // the late channel close must not overwrite the message
    const msg = await js(viewer, "document.getElementById('watch-status').textContent");
    if (!msg.includes('removido')) throw new Error('kick message overwritten: ' + msg);
    console.log('kick: viewer sees "' + msg + '", out of the room and the screen');

    // ---- phase 3b: searching for a room that does not exist, then "Cancelar" ----
    const lost = await newWindow(viewerLog);
    await js(lost, "document.getElementById('nickname').value = 'Perdido'; document.getElementById('code').value = 'k7mq2xpa9d'; connectRoom = () => {}; document.getElementById('join-form').requestSubmit();", true); // the server answers "no such room" at once; a room that never answers is simulated
    await until(lost, "!document.getElementById('stage-wait').hidden", 8000).catch(async (e) => { console.error(await js(lost, "JSON.stringify({ r: Boolean(room), slow: room?.slow, st: document.getElementById('watch-status').textContent, home: document.getElementById('home').hidden, ended: document.getElementById('room-ended-text').textContent })")); throw e; });
    const waiting = await js(lost, "[document.getElementById('share-start').hidden, getComputedStyle(document.getElementById('audience-toggle')).display === 'none', getComputedStyle(document.getElementById('audience-panel')).display === 'none'].join(',')");
    if (waiting !== 'true,true,true') throw new Error('while searching, the room shows its controls: ' + waiting);
    await js(lost, "document.getElementById('join-cancel').click()");
    const cancelled = await js(lost, "[room === null, !document.getElementById('home').hidden, !document.getElementById('join-submit').disabled, document.getElementById('join-submit').getAttribute('aria-busy') !== 'true', document.activeElement.id].join(',')");
    if (cancelled !== 'true,true,true,true,code') throw new Error('cancel did not restore the home screen: ' + cancelled);
    lost.destroy();
    console.log('joining a missing room: controls hidden while searching, Cancelar back to the home screen');

    // ---- phase 3c: someone with another protocol is refused, stays out of the list, the host is told ----
    await js(host, `(async () => {
      const p = await openPeer();
      window.smokeRefusal = [];
      const c = p.connect(Telao.peerIdFor(Telao.normalizeRoomCode(${JSON.stringify(code)})), { metadata: { name: 'Intruso', protocol: 999 }, reliable: true });
      c.on('data', (d) => window.smokeRefusal.push(d));
      window.smokeFake = p;
    })()`);
    await until(host, 'window.smokeRefusal && window.smokeRefusal.length > 0', 15000);
    const refusal = await js(host, 'JSON.stringify(window.smokeRefusal[0])');
    if (refusal !== JSON.stringify({ type: 'refused', protocol: 2 })) throw new Error('refusal wrong: ' + refusal);
    const refusedState = await js(host, "[...room.host.members.keys()].includes(window.smokeFake.id) + '|' + document.getElementById('toast').textContent");
    if (refusedState !== 'false|Intruso tentou entrar com outra versão do Telão.') throw new Error('refused peer handling wrong: ' + refusedState);
    await js(host, 'window.smokeFake.destroy()');
    console.log('other protocol: refused, not listed, host saw "' + refusedState.split('|')[1] + '"');

    // ---- phase 4: a member whose app dies (no "Sair") leaves the lists (regression from 0.5) ----
    await js(viewer, "document.getElementById('leave').click()");
    await wait(500);
    await joinRoom(viewer, 'Smoke Tester', code);
    await until(host, "document.querySelectorAll('#viewer-list li').length === 1");
    await until(viewer, "document.getElementById('watch-status').textContent === 'Assistindo Host' && document.getElementById('remote').videoWidth > 0", 15000);
    const t0 = Date.now();
    viewer.webContents.forcefullyCrashRenderer();
    await until(host, "document.querySelectorAll('#viewer-list li').length === 0", 20000);
    const tScreen = ((Date.now() - t0) / 1000).toFixed(1);
    await until(host, "document.querySelectorAll('#audience-panel li').length === 1", 20000).catch(async (err) => {
      console.error('room list still:', await memberNames(host), '| room host members:', await js(host, 'room.host.members.size'));
      throw err;
    });
    console.log('crashed member left the screen list after', tScreen + 's');
    console.log('crashed member left the screen and room lists after', ((Date.now() - t0) / 1000).toFixed(1) + 's');
    viewer.destroy();
    // Host was sharing that window: closing it ends Host's share, but Host stays in the room.
    await until(host, "!broadcaster && document.getElementById('live').hidden && document.getElementById('watch-status').textContent === 'Na sala'", 10000);
    console.log('shared window closed: Host stopped sharing and stayed in the room');
    await startHost(host, { audio: 'none', quality: '480p30', selector: '.source[data-screen]' });

    // ---- keyboard: S opens the picker while sharing; Shift+S with nobody watching stops at once (no confirmation) ----
    const key = (win, k, shiftKey = false) => js(win, `document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: ${shiftKey}, bubbles: true }))`);
    await key(host, 's');
    await until(host, "!document.getElementById('picker').hidden", 5000);
    await js(host, "document.getElementById('picker-back').click()");
    await key(host, 'S', true);
    await until(host, '!broadcaster', 5000);
    console.log('keyboard: S opened the picker, Shift+S stopped at once with nobody watching');
    await startHost(host, { audio: 'none', quality: '480p30', selector: '.source[data-screen]' });

    // ---- phase 5: two people share, a viewer switches screens, the room host leaves ----
    const beto = await newWindow(viewerLog);
    const caio = await newWindow(viewerLog);
    await joinRoom(beto, 'Beto', code);
    await joinRoom(caio, 'Caio', code);
    await until(beto, "document.getElementById('watch-status').textContent === 'Assistindo Host'").catch(async (err) => {
      console.error('beto:', await js(beto, "JSON.stringify({ status: document.getElementById('watch-status').textContent, chips: document.getElementById('sharer-list').textContent, watching: room?.watching?.peerId, call: Boolean(room?.watching?.call), empty: document.getElementById('stage-empty').textContent })"));
      console.error('host viewers:', await js(host, "document.getElementById('viewer-list').textContent + ' | sharing: ' + Boolean(broadcaster)"));
      throw err;
    });
    await startHost(caio, { audio: 'none', quality: '480p30', selector: '.source[data-screen]' });
    await until(beto, "document.querySelectorAll('#sharer-list .chip').length === 2");
    await js(beto, "[...document.querySelectorAll('#sharer-list .chip')].find((c) => c.textContent.startsWith('Caio')).click()");
    await until(beto, "document.getElementById('watch-status').textContent === 'Assistindo Caio' && document.getElementById('remote').videoWidth > 0", 20000);
    // Beto left Host's screen (Caio still watches it); Caio's screen got Beto.
    await until(host, "document.getElementById('viewer-list').textContent === 'Caio'", 10000);
    await until(caio, "[...document.querySelectorAll('#viewer-list li')].map((li) => li.textContent).sort().join(',') === 'Beto,Host'", 10000);
    console.log('two screens shared (each sharer watches the other); Beto switched from Host to Caio');
    // SMOKE_SHOT=<folder> saves what Beto and Caio see, to eyeball the room layout.
    if (process.env.SMOKE_SHOT) {
      for (const [name, win] of [['beto', beto], ['caio', caio]]) fs.writeFileSync(path.join(process.env.SMOKE_SHOT, `room-${name}.png`), (await win.webContents.capturePage()).toPNG());
    }

    // ---- cameras: Caio turns hers on; Beto and Host get it on its own connection, apart from the screen they watch ----
    if (await js(caio, "document.getElementById('camera-toggle').getAttribute('aria-label') !== 'Câmera (desligada)' || document.getElementById('camera-toggle').hasAttribute('aria-pressed') || Boolean(camera)")) throw new Error('the camera must start off in a room');
    await js(caio, "document.getElementById('camera-toggle').click(); document.getElementById('camera-switch').focus(); document.getElementById('camera-switch').click()");
    const mine = "(() => { const v = document.querySelector('#cameras figure.me video'); return Boolean(camera) && v?.srcObject === camera.stream && getComputedStyle(v).transform !== 'none' && camera.stream.getAudioTracks().length === 0 && document.getElementById('camera-toggle').getAttribute('aria-label') === 'Câmera (ligada)'; })()";
    await until(caio, mine, 15000).catch(async (err) => {
      console.error('caio camera:', await js(caio, "document.getElementById('camera-error').textContent + ' | ' + Boolean(camera)"));
      throw err;
    });
    // Turning it on keeps the focus on the button (aria-disabled while busy, never disabled) and is announced.
    const a11y = await js(caio, "[document.activeElement.id, document.getElementById('camera-switch').disabled, document.getElementById('camera-switch').getAttribute('aria-disabled'), document.getElementById('sr-live').textContent].join('|')");
    if (a11y !== 'camera-switch|false|false|Câmera ligada') throw new Error('camera switch focus/announcement wrong: ' + a11y);
    await js(caio, "document.getElementById('camera-toggle').click()"); // close the popover
    const camWidth = "(async () => { const c = [...room.cams.values()][0]; let w = 0; (await c?.call?.peerConnection?.getStats())?.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'video') w = x.frameWidth || 0; }); return w; })()";
    for (const [name, win] of [['Beto', beto], ['Host', host]]) {
      await until(win, "room.cams.size === 1 && document.querySelector('#cameras figcaption')?.textContent === 'Caio' && document.getElementById('cameras').classList.contains('strip') && document.querySelector('#cameras figure').offsetWidth === 200", 15000);
      const w = await until(win, camWidth, 20000).catch(async (err) => {
        console.error(name, 'camera:', await js(win, "JSON.stringify([...room.cams.values()].map((c) => ({ call: Boolean(c.call), stream: Boolean(c.stream) })))"));
        throw err;
      });
      console.log(`camera: ${name} receives Caio's camera at frameWidth ${w}`);
    }
    if (!(await js(beto, "document.getElementById('watch-status').textContent === 'Assistindo Caio' && room.watching?.peerId !== [...room.cams.keys()][0]"))) throw new Error('the camera took over the screen connection');
    // The strip folds to "Câmeras (1)" and comes back; the choice is only for this window.
    await js(beto, "document.getElementById('cameras-fold').click()");
    const folded = await js(beto, "[document.getElementById('cameras').classList.contains('folded'), getComputedStyle(document.getElementById('camera-tiles')).display, document.getElementById('cameras-fold').getAttribute('aria-expanded'), document.getElementById('cameras-fold').textContent].join('|')");
    if (folded !== 'true|none|false|Câmeras (1)') throw new Error('folding the camera strip wrong: ' + folded);
    await js(beto, "document.getElementById('cameras-fold').click()");
    if (await js(beto, "document.getElementById('cameras').classList.contains('folded') || getComputedStyle(document.getElementById('camera-tiles')).display === 'none'")) throw new Error('the camera strip did not come back');
    console.log('camera: Beto folded the strip to "Câmeras (1)" and brought it back');

    // Switching the device while on: the same deviceId through replaceStream (the fake device may be the only one); Beto keeps receiving.
    const camFrames = "(async () => { let f = 0; (await [...room.cams.values()][0]?.call?.peerConnection?.getStats())?.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'video') f = x.framesDecoded || 0; }); return f; })()";
    await js(caio, "window.smokeOldCam = camera.stream.getVideoTracks()[0]; const d = document.getElementById('camera-device'); d.value = d.options[d.options.length - 1].value; d.dispatchEvent(new Event('change'))");
    await until(caio, "!cameraBusy && camera.stream.getVideoTracks()[0] !== window.smokeOldCam && window.smokeOldCam.readyState === 'ended' && document.querySelector('#cameras figure.me video').srcObject === camera.stream", 10000);
    const cf0 = await js(beto, camFrames);
    await wait(2000);
    const cf1 = await js(beto, camFrames);
    if (!(cf1 > cf0)) throw new Error(`Beto stopped receiving Caio's camera after the device switch (${cf0} -> ${cf1})`);
    console.log(`camera: device switched while on (replaceStream); Beto kept receiving (${cf0} -> ${cf1} frames)`);

    // Off by the button: the tile goes away for the others. Back on with the C key.
    await js(caio, "document.getElementById('camera-toggle').click(); document.getElementById('camera-switch').click(); document.getElementById('camera-toggle').click()");
    if (await js(caio, "Boolean(camera) || document.getElementById('sr-live').textContent !== 'Câmera desligada'")) throw new Error('turning the camera off by the button failed');
    for (const win of [beto, host]) await until(win, "room.cams.size === 0 && document.getElementById('cameras').hidden", 15000);
    console.log("camera: Caio turned it off by the button; Beto and Host dropped the tile");
    await key(caio, 'c');
    await until(caio, mine, 15000);
    for (const win of [beto, host]) await until(win, "room.cams.size === 1 && !document.getElementById('cameras').hidden", 15000);
    console.log('camera: C turned it back on');
    // C is ignored while choosing in a field.
    await js(caio, "document.getElementById('camera-device').focus(); document.getElementById('camera-device').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }))");
    await wait(800);
    if (!(await js(caio, "Boolean(camera) && !cameraBusy"))) throw new Error('C toggled the camera while the camera field had the focus');
    await js(caio, "document.activeElement.blur()");
    await js(caio, "window.smokeCamTracks = camera.stream.getTracks()");
    // Host turns its camera on before leaving: it must go away for the others with the host.
    await key(host, 'c');
    await until(host, "Boolean(camera)", 15000);
    for (const win of [beto, caio]) await until(win, `room.cams.size === ${win === beto ? 2 : 1} && [...document.querySelectorAll('#cameras figcaption')].some((c) => c.textContent === 'Host')`, 15000);

    const betoFrames = () => js(beto, "document.getElementById('remote').getVideoPlaybackQuality().totalVideoFrames");
    const fBefore = await betoFrames();
    await clickTwice(host, '#leave');
    // Beto joined before Caio, so Beto takes over; Caio's screen stays up and is re-announced.
    const state = (win) => js(win, "JSON.stringify({ status: document.getElementById('watch-status').textContent, members: document.getElementById('audience-panel').textContent, inRoom: Boolean(room), host: Boolean(room?.host), conn: Boolean(room?.conn?.open), last: room?.last?.hostId === room?.peer?.id ? 'me' : room?.last?.hostId })");
    await until(beto, "/Beto \\(você\\) · anfitrião/.test(document.getElementById('audience-panel').textContent) && document.querySelectorAll('#audience-panel li').length === 2", 30000).catch(async (err) => {
      console.error('beto:', await state(beto), '\ncaio:', await state(caio));
      throw err;
    });
    await until(caio, "document.querySelectorAll('#audience-panel li').length === 2 && document.getElementById('audience-panel').textContent.includes('Beto · anfitrião')", 30000);
    await until(beto, "document.querySelectorAll('#sharer-list .chip').length === 1 && document.getElementById('watch-status').textContent === 'Assistindo Caio'", 15000);
    if ((await betoFrames()) <= fBefore) throw new Error('Beto stopped receiving Caio during the host change');
    if (!(await js(beto, "document.querySelectorAll('#audience-panel .kick').length === 1"))) throw new Error('new room host cannot kick');
    // Caio was watching Host's screen: she must let it go, not keep dialing a peer that is gone.
    // Caio shares, so with nothing to watch her stage shows her own screen (full size, not the corner thumbnail).
    await until(caio, "!room.watching && !document.getElementById('self').hidden && !document.getElementById('self').classList.contains('pip')", 15000);
    for (let i = 0; i < 6; i++, await wait(500)) if (await js(caio, 'Boolean(room.watching)')) throw new Error("Caio keeps reconnecting to the departed host's screen");
    console.log('room host left: Beto took over, Caio still sharing, Beto kept watching, Caio dropped the old screen');
    // Caio's screen fills her stage with the preview on: someone else's camera must not cover "Ocultar prévia" (strip or folded).
    await js(caio, "document.getElementById('self').classList.contains('off') && document.getElementById('preview-toggle').click()");
    await key(beto, 'c');
    await until(caio, "room.cams.size === 1 && document.getElementById('cameras').classList.contains('strip') && !document.getElementById('self').classList.contains('off')", 15000);
    const previewFree = "(() => { const b = document.getElementById('preview-toggle').getBoundingClientRect(); return document.getElementById('preview-toggle').contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); })()";
    if (!(await js(caio, previewFree))) throw new Error('the camera strip covers "Ocultar prévia"');
    await js(caio, "document.getElementById('cameras-fold').click()");
    const foldedFree = await js(caio, previewFree);
    await js(caio, "document.getElementById('cameras-fold').click()");
    if (!foldedFree) throw new Error('"Câmeras (N)" covers "Ocultar prévia"');
    await key(beto, 'c');
    await until(caio, "room.cams.size === 0", 15000);
    console.log('camera: with our screen filling the stage, the strip and "Câmeras (N)" keep clear of "Ocultar prévia"');
    await until(beto, "room.last.cameras.length === 1 && room.last.cameras[0].name === 'Caio' && room.cams.size === 1", 15000);
    await until(beto, camWidth, 10000);
    await until(caio, "room.cams.size === 0 && ![...document.querySelectorAll('#cameras figcaption')].some((c) => c.textContent === 'Host')", 15000);
    console.log("camera: the room host left with the camera on; it went away for Beto and Caio");
    console.log("camera: Caio's camera survived the host change (re-announced to Beto)");
    await clickTwice(caio, '#leave');
    if (!(await js(caio, "!camera && window.smokeCamTracks.every((t) => t.readyState === 'ended')"))) throw new Error('leaving the room left the camera on');
    await until(beto, "room.cams.size === 0 && document.getElementById('cameras').hidden", 15000);
    console.log("camera: leaving stopped Caio's camera and Beto dropped it");
    await until(beto, "document.querySelectorAll('#audience-panel li').length === 1 && !document.getElementById('stage-empty').hidden", 15000).catch(async (err) => { console.error('beto at end:', await state(beto), await js(beto, "JSON.stringify({ sharers: room?.last?.sharers.length, watching: Boolean(room?.watching), src: Boolean(document.getElementById('remote').srcObject), settle: room?.settleUntil - Date.now() })")); throw err; });
    // No screen on the stage: the cameras are a grid, ours mirrored in it.
    await key(beto, 'c');
    await until(beto, "Boolean(camera) && !document.getElementById('cameras').hidden && !document.getElementById('cameras').classList.contains('strip') && document.querySelector('#cameras figure.me') && document.getElementById('stage-empty').hidden", 15000);
    console.log('camera: with no screen on, the cameras are a grid');
    await js(beto, "document.getElementById('leave').click()");
    await key(beto, 'c'); // out of the room: nothing happens
    await wait(800);
    if (await js(beto, "Boolean(camera) || cameraBusy || !document.getElementById('camera-pop').hidden || room !== null")) throw new Error('C did something outside a room');
    console.log('last members left; room closed (C ignored outside the room)');

    console.log('SMOKE OK');
    app.exit(0);
  } catch (err) {
    console.error('SMOKE FAILED:', err.message);
    if (viewerLog.length) console.error('viewer console:\n  ' + viewerLog.join('\n  '));
    app.exit(1);
  }
});
