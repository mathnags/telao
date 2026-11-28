/* global Peer, Telao */
const $ = (id) => document.getElementById(id);
const views = ['home', 'picker', 'room'];
const popovers = [];
const show = (name) => {
  if (name !== 'home') $('home').classList.remove('intro'); // the home entrance plays once per launch
  views.forEach((v) => ($(v).hidden = v !== name));
  window.scrollTo(0, 0); // a view never opens scrolled to where the last one was left
  popovers.forEach((p) => p.close(false));
};

// A small popover anchored to its button: Esc, a click outside or tabbing out close it;
// focus moves in on open and goes back to the button on Esc or on the button's own click.
function popover(toggle, pop, firstFocus) {
  const close = (restoreFocus) => {
    if (pop.hidden) return;
    pop.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  };
  toggle.addEventListener('click', () => {
    if (!pop.hidden) return close(true);
    pop.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    firstFocus().focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || pop.hidden) return;
    e.preventDefault();
    close(true);
  });
  document.addEventListener('pointerdown', (e) => !pop.contains(e.target) && !toggle.contains(e.target) && close(false));
  pop.addEventListener('focusout', (e) => e.relatedTarget && !pop.contains(e.relatedTarget) && e.relatedTarget !== toggle && close(false));
  popovers.push({ close });
}
const pretty = (code) => code.match(/.{1,4}/g).join('-');
const setIcon = (button, id) => button.querySelector('use').setAttribute('href', `#${id}`);
const setLabel = (button, text) => (button.querySelector('.label').textContent = text);

// Per-device conveniences only; the app works the same if storage is unavailable.
const pref = {
  get(key, fallback) {
    try {
      return localStorage.getItem(`telao.${key}`) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`telao.${key}`, String(value));
    } catch {
      // storage unavailable: preference just isn't remembered
    }
  },
};

let broadcaster = null;

async function newPeer(id) {
  const config = { iceServers: await window.desktop.iceServers() };
  return id ? new Peer(id, { config }) : new Peer({ config });
}

// PeerJS doesn't reconnect to the signaling server by itself. Not right away: destroy() also emits
// 'disconnected' before marking the peer destroyed, and reconnecting then would keep the id taken.
function keepRegistered(peer) {
  peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 1000));
}

// ---------- audio devices ----------
// Fills a <select> with devices of one kind, keeping the first ("none"/"default") option and the saved choice.
async function fillDevices(select, kind, saved, fallbackLabel) {
  let devices = [];
  try {
    devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
  } catch (err) {
    console.warn('could not list devices', err);
  }
  const keep = select.options[0];
  select.replaceChildren(keep, ...devices.map((d, i) => new Option(d.label || `${fallbackLabel} ${i + 1}`, d.deviceId)));
  select.value = devices.some((d) => d.deviceId === saved) ? saved : '';
}
const refreshDevices = () =>
  Promise.all([
    fillDevices($('mic'), 'audioinput', pref.get('mic', ''), 'Microfone'),
    fillDevices($('sink'), 'audiooutput', pref.get('sink', ''), 'Saída'),
  ]).then(() => {
    syncOptionsSummary();
    return applySink();
  });

// ---------- host ----------
const AUDIO_LABEL = { none: 'sem som', window: 'som só da janela', system: 'som do PC' };
const WINDOW_SOUND_NEEDS_WINDOW = 'Para levar só o som da janela, escolha a janela do jogo (não a tela inteira).';
// Friendly text for a failed capture; the technical detail stays in the console.
function captureError(err) {
  console.warn('capture failed', err);
  if (err.type) return err.message; // from openPeer(): already a friendly message
  if (err.name === 'NotAllowedError') return 'O Windows não liberou a captura dessa tela. Escolha de novo.';
  if (err.name === 'NotReadableError' || err.name === 'AbortError') return 'Não consegui ler essa tela ou janela: ela pode ter sido fechada ou estar em uso. Escolha de novo.';
  return 'Não consegui capturar essa tela ou janela. Tente de novo ou escolha outra.';
}
const reason = (err) => {
  console.warn('room error', err);
  return err.type ? err.message : 'Algo deu errado. Tente de novo.';
};
const audioMode = () => document.querySelector('input[name="audio"]:checked')?.value || 'none';
let switching = false; // picker opened from "Trocar o que mostrar" while live
let currentQuality = Telao.qualityFor();
let audioCtx = null;
const ctx = () => {
  audioCtx ??= new AudioContext();
  audioCtx.resume().catch(() => {});
  return audioCtx;
};

async function openPicker() {
  $('picker-error').textContent = '';
  $('picker-title').textContent = switching ? 'Trocar o que você está mostrando' : 'O que você quer mostrar?';
  show('picker');
  refreshDevices();
  for (const id of ['screens', 'windows']) {
    $(id).replaceChildren();
    $(`${id}-group`).hidden = true;
  }
  picked = null;
  $('share-confirm').disabled = true;
  $('picked-name').textContent = 'Escolha uma tela ou janela acima.';
  syncPickerHints();
  try {
    const list = await window.desktop.listSources();
    const seen = new Map(); // two windows with the same title get " (2)", " (3)"
    for (const s of list) {
      const n = (seen.get(s.name) ?? 0) + 1;
      seen.set(s.name, n);
      const name = n > 1 ? `${s.name} (${n})` : s.name;
      const btn = document.createElement('button');
      btn.className = 'source';
      btn.title = name; // full name when the label is cut off
      if (s.screen) btn.dataset.screen = '';
      const img = document.createElement('img');
      img.src = s.thumb;
      img.alt = '';
      const frame = document.createElement('span');
      frame.className = 'thumb'; // clips the hover zoom
      frame.append(img);
      const label = document.createElement('span');
      label.textContent = s.screen ? `Tela inteira — ${name}` : name;
      btn.append(frame, label);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => selectSource(btn, s, label.textContent));
      const group = s.screen ? 'screens' : 'windows';
      $(group).append(btn);
      $(`${group}-group`).hidden = false;
    }
  } catch (err) {
    console.warn('could not list sources', err);
    $('picker-error').textContent = 'Não consegui listar as telas e janelas. Toque em "Atualizar lista" para tentar de novo.';
  }
}

// What to tell the user about the choice so far, only when it matters: a whole screen cannot
// give "only this window's sound", and the tip about games shows only in that mode.
function syncPickerHints() {
  const mode = audioMode();
  $('picker-hint').hidden = mode !== 'window';
  const err = $('picker-error');
  if (mode === 'window' && picked?.screen) err.textContent = WINDOW_SOUND_NEEDS_WINDOW;
  else if (err.textContent === WINDOW_SOUND_NEEDS_WINDOW) err.textContent = ''; // other errors stay
}
// One line under the footer button summarising sound, mic and quality.
function syncOptionsSummary() {
  const sound = AUDIO_LABEL[audioMode()];
  const parts = [sound[0].toUpperCase() + sound.slice(1)];
  if ($('mic').value) parts.push('microfone');
  parts.push(Telao.qualityFor($('quality').value).label.split(' (')[0]); // "Automático (ajusta…)" -> "Automático"
  $('options-summary').textContent = parts.join(' · ');
}

// What we hand to WebRTC always has one video and exactly one audio track (silent if needed),
// so switching sources can swap tracks without renegotiating with each friend. When the mic is
// on, its voice and the PC/window sound are mixed into that one track; the raw tracks feeding
// the mix are kept on `stream.sources` so they can be released (mic light off) later.
function buildOutgoing(video, audioTracks) {
  if (audioTracks.length === 1) {
    const out = new MediaStream([video, audioTracks[0]]);
    out.sources = [];
    return out;
  }
  const dest = ctx().createMediaStreamDestination();
  for (const t of audioTracks) ctx().createMediaStreamSource(new MediaStream([t])).connect(dest);
  const out = new MediaStream([video, ...dest.stream.getAudioTracks()]);
  out.sources = audioTracks;
  return out;
}
const releaseSources = (stream) => stream?.sources?.forEach((t) => t.stop());
const releaseAll = (stream) => {
  stream?.getTracks().forEach((t) => t.stop());
  releaseSources(stream);
};

async function captureSource(source, mode, quality) {
  // "Som do PC" can come from the default output only, or from every output (headset + speakers).
  const mainMode = mode === 'system' && $('output-scope').value === 'all' ? 'system-all' : mode;
  const capture = async (m) => {
    await window.desktop.chooseSource(source.id, m);
    // restrictOwnAudio makes Chromium use Windows process loopback, which works with 7.1 outputs
    // (plain device loopback fails there with AUDCLNT_E_UNSUPPORTED_FORMAT).
    // Game sound is not a voice: no echo cancelling, noise removal or volume levelling (they muffle it).
    const audio = m !== 'none' && { restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const fps = { ideal: quality.fps, max: quality.fps };
    return navigator.mediaDevices.getDisplayMedia({ video: { width: { max: quality.width }, height: { max: quality.height }, frameRate: fps }, audio });
  };
  let stream;
  let audioFailed = false;
  try {
    stream = await capture(mainMode);
  } catch (err) {
    // If Windows refuses the audio, share the video anyway (unless the user denied capture).
    if (mode === 'none' || err.name === 'NotAllowedError') throw err;
    audioFailed = true;
    stream = await capture('none');
  }
  const [video] = stream.getVideoTracks();
  // Fixed presets: keep frame rate, drop resolution under pressure. Auto: let WebRTC balance both.
  video.contentHint = quality.auto ? '' : 'motion';
  // Enforce the chosen size even if the capture ignored the request constraints (aspect ratio is kept).
  await video
    .applyConstraints({ width: { max: quality.width }, height: { max: quality.height }, frameRate: { max: quality.fps } })
    .catch((err) => console.warn('quality constraints not applied', err));

  const audio = stream.getAudioTracks();
  let micFailed = false;
  let micLabel = '';
  const micId = $('mic').value;
  if (micId) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: micId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      audio.push(...mic.getAudioTracks());
      micLabel = $('mic').selectedOptions[0]?.textContent || 'microfone';
    } catch (err) {
      console.warn('microphone unavailable', err);
      micFailed = true;
    }
  }
  const silent = !audio.length;
  if (silent) audio.push(...ctx().createMediaStreamDestination().stream.getAudioTracks());
  try {
    const stream = buildOutgoing(video, audio);
    stream.silent = silent; // the diagnostics skip the sound line when there is none
    for (const t of stream.getAudioTracks()) t.contentHint = 'music'; // the encoder keeps the full band
    return { stream, audioFailed, micFailed, micLabel };
  } catch (err) {
    [video, ...audio].forEach((t) => t.stop());
    throw err;
  }
}

function captureWarning(mode, { audioFailed, micFailed }) {
  const parts = [];
  if (audioFailed) {
    parts.push(
      mode === 'window'
        ? 'Não consegui capturar o som dessa janela: use "Trocar o que mostrar" e escolha "Som do PC".'
        : 'Não consegui capturar o som do PC: tente trocar de novo; se não der, mudar a saída de áudio do Windows para Estéreo costuma resolver.',
    );
  }
  if (micFailed) parts.push('Não consegui abrir o microfone escolhido (ele pode estar desconectado ou em uso).');
  return parts.join(' ');
}

function showLive(source, mode, quality, captured) {
  const sound = captured.audioFailed ? 'sem som' : mode === 'system' && $('output-scope').value === 'all' ? 'som de todas as saídas' : AUDIO_LABEL[mode];
  const mic = captured.micLabel ? ` · microfone: ${captured.micLabel}` : '';
  $('live-info').textContent = `${source.screen ? 'Tela inteira' : source.name} · ${quality.label} · ${sound}${mic}`;
  applyPreview();
  $('live-error').textContent = captureWarning(mode, captured);
  const [video] = captured.stream.getVideoTracks();
  // Shared window closed: stop only if it is still the source being broadcast.
  video.addEventListener('ended', () => broadcaster?.stream.getVideoTracks()[0] === video && stopBroadcast());
  $('live').hidden = false;
  show('room');
  renderRoom();
}
const shareLabel = (source) => (source.screen ? 'Tela inteira' : source.name);

let starting = false;

// A click only selects; "Compartilhar tela" starts (or switches) the share.
let picked = null;
function selectSource(btn, source, name) {
  for (const b of $('sources').querySelectorAll('.source')) b.setAttribute('aria-pressed', String(b === btn));
  picked = source;
  syncPickerHints();
  $('picked-name').textContent = name;
  $('share-confirm').disabled = false;
}

async function pickSource(source) {
  if (starting) return; // double-click would orphan a capture
  const mode = audioMode();
  if (mode === 'window' && source.screen) {
    $('picker-error').textContent = WINDOW_SOUND_NEEDS_WINDOW;
    return;
  }
  starting = true;
  $('share-confirm').disabled = true; // the capture takes a moment; no second pick meanwhile
  $('sources').inert = true;
  try {
    if (switching && broadcaster) await switchSource(source, mode);
    else if (!broadcaster) await startBroadcast(source, mode);
  } finally {
    starting = false;
    $('sources').inert = false;
    $('share-confirm').disabled = !picked;
  }
}

// Our screen gets its own peer inside the room (telao-<code>-<random>); friends connect to it directly.
async function startBroadcast(source, mode) {
  const quality = Telao.qualityFor($('quality').value);
  const r = room;
  if (!r) return show('home');
  let captured;
  let peer;
  try {
    captured = await captureSource(source, mode, quality);
    peer = await openPeer(Telao.sharerPeerId(r.code, Telao.createRoomCode()));
  } catch (err) {
    releaseAll(captured?.stream);
    peer?.destroy();
    $('picker-error').textContent = captureError(err);
    return;
  }
  if (room !== r || broadcaster) {
    releaseAll(captured.stream); // left the room (or started twice) meanwhile
    return peer.destroy();
  }
  currentQuality = quality;
  keepRegistered(peer);
  broadcaster = new Telao.Broadcaster(peer, captured.stream, { onViewers: (names) => renderViewers(names), onCall: tuneSender });
  broadcaster.label = shareLabel(source);
  peer.on('error', (err) => ($('live-error').textContent = Telao.errorMessage(err.type)));
  renderViewers([]);
  announceShare();
  showLive(source, mode, quality, captured);
}

// Same room, same friends: capture the new source and swap tracks on every connection.
async function switchSource(source, mode) {
  const quality = Telao.qualityFor($('quality').value);
  let captured;
  try {
    captured = await captureSource(source, mode, quality);
  } catch (err) {
    $('picker-error').textContent = `${captureError(err)} A transmissão continua como estava.`;
    return;
  }
  if (!broadcaster) return releaseAll(captured.stream); // stopped meanwhile
  switching = false;
  currentQuality = quality;
  const b = broadcaster; // stopBroadcast() may run while we await
  const old = b.stream;
  await b.replaceStream(captured.stream);
  releaseSources(old);
  if (broadcaster !== b) return;
  for (const call of b.calls.values()) applyBitrate(call.peerConnection);
  b.label = shareLabel(source);
  announceShare();
  showLive(source, mode, quality, captured);
}

// Who is watching our screen, as plain text ("Ana · Beto"). The room host gets an × beside each
// name it can match to exactly one room member; removing people is the room host's job.
let viewerNames = [];
let viewersKey = '';
function renderViewers(names = viewerNames) {
  viewerNames = names;
  const n = names.length;
  // The list sits in a live region: rebuild only when what it shows changed, or readers repeat it.
  const amHostNow = Boolean(room?.host) && room.last?.hostId === room.peer?.id;
  const key = JSON.stringify([names, amHostNow, amHostNow ? (room?.last?.members ?? []).map((m) => [m.id, m.name]) : 0]);
  if (key === viewersKey) return;
  viewersKey = key;
  $('viewers').querySelector('span').textContent = n
    ? `${n} ${n === 1 ? 'pessoa assistindo a sua tela' : 'pessoas assistindo a sua tela'}`
    : 'Ninguém assistindo a sua tela ainda.';
  $('on-air-text').textContent = `Você está no ar · ${n} assistindo`;
  const list = $('viewer-list');
  const known = new Set([...list.children].map((li) => li.textContent));
  const members = room?.last?.members ?? [];
  const amHost = Boolean(room?.host) && room.last?.hostId === room.peer?.id;
  list.replaceChildren(
    ...names.map((name) => {
      const li = document.createElement('li');
      li.textContent = name; // never innerHTML: names come from other machines
      if (known.has(name)) li.classList.add('stay'); // only newcomers get the entrance animation
      const matches = members.filter((m) => m.name === name && m.id !== room?.peer?.id);
      if (amHost && matches.length === 1) li.append(kickButton(matches[0]));
      return li;
    }),
  );
}

function kickButton({ id, name }) {
  const kick = document.createElement('button');
  kick.className = 'kick';
  kick.setAttribute('aria-label', `Remover ${name} da sala`);
  kick.title = `Remover ${name} da sala`;
  kick.innerHTML = '<svg aria-hidden="true" focusable="false" class="icon"><use href="#i-x" /></svg>'; // static markup only
  kick.addEventListener('click', () => room?.host?.kick(id));
  return kick;
}

async function applyBitrate(pc) {
  if (pc.connectionState !== 'connected') return;
  for (const sender of pc.getSenders()) {
    const params = sender.getParameters();
    if (!params.encodings?.length) continue;
    if (sender.track?.kind === 'audio') {
      params.encodings[0].maxBitrate = Telao.AUDIO_BPS;
      await sender.setParameters(params).catch((err) => console.warn('audio bitrate not applied', err));
      continue;
    }
    if (sender.track?.kind !== 'video') continue;
    params.encodings[0].maxBitrate = currentQuality.kbps * 1000; // per friend; mesh, so upload = kbps × friends
    // Auto: trade resolution and fps evenly (screen capture otherwise keeps resolution and drops fps).
    // Fixed presets set none: 'maintain-framerate' pinned viewers at 480x270 in the smoke test.
    if (currentQuality.auto) params.degradationPreference = 'balanced';
    else delete params.degradationPreference;
    await sender.setParameters(params).catch((err) => console.warn('maxBitrate not applied', err));
  }
}

function tuneSender(call) {
  const pc = call.peerConnection;
  pc.addEventListener('connectionstatechange', () => applyBitrate(pc));
}

// Stop sharing; we stay in the room (and keep watching others).
function stopBroadcast() {
  const stream = broadcaster?.stream;
  broadcaster?.stop();
  releaseSources(stream); // mic and raw capture behind the mix
  broadcaster = null;
  switching = false;
  $('preview').srcObject = null;
  $('diag').open = false; // its toggle handler stops the stats timer
  diagPrev = { call: null, stats: new Map() };
  renderViewers([]);
  $('live').hidden = true;
  announceShare();
  if (room && !$('picker').hidden) show('room');
  renderRoom();
}

// Hiding our own preview saves decoding and drawing it; what friends receive is unchanged.
function applyPreview() {
  const off = pref.get('preview', '') === 'off';
  $('preview').hidden = off;
  $('preview').srcObject = off ? null : (broadcaster?.stream ?? null);
  setLabel($('preview-toggle'), off ? 'Mostrar preview' : 'Ocultar preview');
  setIcon($('preview-toggle'), off ? 'i-eye' : 'i-x');
  $('preview-toggle').setAttribute('aria-pressed', String(off));
  $('self').classList.toggle('off', off);
}
$('preview-toggle').addEventListener('click', () => {
  pref.set('preview', $('preview').hidden ? '' : 'off');
  applyPreview();
});

// Diagnostics: what the encoder really does for the first friend (GPU or CPU, fps, what limits it).
const LIMITED_BY = { none: 'nada', cpu: 'processador', bandwidth: 'internet', other: 'outro motivo' };
let diagTimer;
let diagPrev = { call: null, stats: new Map() };
async function updateDiag() {
  const call = broadcaster && [...broadcaster.calls.values()][0];
  const out = $('diag-out');
  if (!call?.peerConnection) return (out.textContent = 'Os números aparecem quando alguém estiver assistindo.');
  if (diagPrev.call !== call) diagPrev = { call, stats: new Map() };
  const report = await call.peerConnection.getStats();
  const lines = [];
  report.forEach((s) => {
    if (s.type !== 'outbound-rtp') return;
    const codec = report.get(s.codecId);
    const prev = diagPrev.stats.get(s.id);
    diagPrev.stats.set(s.id, s);
    const kbps = prev ? Math.round(((s.bytesSent - prev.bytesSent) * 8) / (s.timestamp - prev.timestamp)) : '…'; // bits per ms = kbps
    const name = codec?.mimeType?.split('/')[1] ?? '?';
    if (s.kind === 'video') {
      const where = s.powerEfficientEncoder ? 'placa de vídeo' : 'processador';
      lines.push(`Vídeo: ${name} · codificado no(a) ${where} (${s.encoderImplementation ?? '?'})`);
      lines.push(`  ${s.frameWidth ?? '?'}×${s.frameHeight ?? '?'} · ${Math.round(s.framesPerSecond ?? 0)} fps · ${kbps} kbps · limitado por: ${LIMITED_BY[s.qualityLimitationReason] ?? s.qualityLimitationReason}`);
    } else if (!broadcaster?.stream.silent) {
      const stereo = /stereo=1/.test(codec?.sdpFmtpLine ?? '') ? 'estéreo' : 'mono';
      lines.push(`Som: ${name} · ${stereo} · ${kbps} kbps`);
    }
  });
  out.textContent = lines.join('\n') || 'Conectando…';
}
$('diag').addEventListener('toggle', () => {
  clearInterval(diagTimer);
  if (!$('diag').open) return;
  const tick = () => updateDiag().catch((err) => console.warn('stats failed', err));
  tick();
  diagTimer = setInterval(tick, 2000);
});

let copiedTimer;
async function copyCode() {
  try {
    await navigator.clipboard.writeText($('room-code').textContent);
  } catch {
    return; // clipboard refused: the code stays selectable (user-select: all)
  }
  const btn = $('copy');
  setIcon(btn, 'i-check');
  setLabel(btn, 'Copiado!');
  btn.classList.add('copied');
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    setIcon(btn, 'i-copy');
    setLabel(btn, 'Copiar');
    btn.classList.remove('copied');
  }, 1600);
}

// ---------- room ----------
// Everyone in a room (its host too) keeps one data connection to the room host on telao-<code>,
// which says who is in and who shares. Watching a screen = connecting to that sharer's own peer.
// room: { code, name, peer (ours), conn (to the room host), host (RoomHost, if we run it),
//         last (latest room snapshot), watching ({ peerId, conn, call } | null), retryUntil }
let room = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setStatus(text, connecting = false) {
  const status = $('watch-status');
  if (status.textContent !== text) status.textContent = text; // same text again would be re-announced
  status.title = text; // the bar cuts long text
  status.classList.toggle('connecting', connecting);
  // "Na sala" is already on the audience button: keep it for screen readers only.
  status.classList.toggle('sr-only', text === 'Na sala' || $('room').classList.contains('ended'));
}

// Resolves once the signaling server registered the peer; rejects with a friendly message otherwise.
async function openPeer(id) {
  const peer = await newPeer(id);
  return new Promise((resolve, reject) => {
    const fail = (err) => {
      peer.destroy();
      reject(Object.assign(new Error(Telao.errorMessage(err.type)), { type: err.type }));
    };
    peer.once('error', fail);
    peer.once('open', () => {
      peer.off('error', fail);
      resolve(peer);
    });
  });
}

// A field's error sits right under it and marks it invalid; typing in the field clears it.
function fieldError(id, message) {
  $(`${id}-error`).textContent = message;
  $(id).setAttribute('aria-invalid', String(Boolean(message)));
  if (message) $(id).focus();
}
for (const id of ['nickname', 'code']) $(id).addEventListener('input', () => fieldError(id, ''));

function nickname() {
  const raw = $('nickname').value.trim();
  if (!raw) {
    fieldError('nickname', 'Escolha um apelido para a galera saber quem é quem.');
    return null;
  }
  const name = Telao.sanitizeName(raw);
  pref.set('nickname', name);
  return name;
}

function createRoom() {
  const name = nickname();
  if (name) enterRoom(Telao.createRoomCode(), name, true);
}

function joinRoom(event) {
  event.preventDefault();
  const name = nickname();
  if (!name) return;
  const code = Telao.normalizeRoomCode($('code').value);
  if (!code) {
    fieldError('code', `O código tem ${Telao.CODE_LEN} letras e números. Confira e tente de novo.`);
    return;
  }
  const startFs = $('start-fullscreen').checked;
  pref.set('fullscreen', startFs ? '1' : '');
  // Must run inside the submit gesture; the video shows black until a stream arrives.
  if (startFs) $('stage').requestFullscreen().catch((err) => console.warn('fullscreen refused:', err.message));
  enterRoom(code, name, false);
}

async function enterRoom(code, name, create) {
  if (room) return;
  fieldError('nickname', '');
  fieldError('code', '');
  const r = (room = { code, name, peer: null, conn: null, host: null, last: null, watching: null, retryUntil: 0, settleUntil: 0, settleHost: null, dead: new Set() });
  $('room-code').textContent = pretty(code);
  $('room').classList.remove('ended');
  $('room-ended').hidden = true;
  setStatus('Conectando…', true);
  renderRoom();
  show('room');
  refreshDevices();
  try {
    const peer = await openPeer();
    if (room !== r) return peer.destroy();
    r.peer = peer;
    keepRegistered(peer);
    peer.on('call', (call) => answerCall(r, call));
    peer.on('error', (err) => peerError(r, err));
    if (create) await hostRoom(r);
    if (room === r) connectRoom(r);
  } catch (err) {
    if (room === r) endRoom(`Não consegui entrar na sala. ${reason(err)}`);
  }
}

// Take the room's peer id. After the host leaves, the signaling server may hold the id for a few
// seconds, so the successor keeps trying with growing waits.
async function hostRoom(r, retryMs = 0, prev = null) {
  const deadline = Date.now() + retryMs;
  for (let wait = 500; ; wait = Math.min(wait * 2, 4000)) {
    try {
      const peer = await openPeer(Telao.peerIdFor(r.code));
      if (room !== r) return peer.destroy();
      keepRegistered(peer);
      r.host = new Telao.RoomHost(peer, r.code, r.peer.id, { prev });
      return;
    } catch (err) {
      if (err.type !== 'unavailable-id' || Date.now() + wait > deadline || room !== r) throw err;
      await sleep(wait);
    }
  }
}

function connectRoom(r, retryMs = 0) {
  r.retryUntil = Date.now() + retryMs;
  r.conn?.close();
  const conn = r.peer.connect(Telao.peerIdFor(r.code), { metadata: { name: r.name }, reliable: true });
  r.conn = conn;
  let opened = false;
  let gotRoom = false;
  const current = () => room === r && r.conn === conn;
  setTimeout(() => current() && !opened && retryOrEnd(r), 10000); // never answered
  conn.on('open', () => {
    opened = true;
    // A 0.5 broadcast also answers on telao-<code>, but never sends the room list.
    setTimeout(() => current() && !gotRoom && endRoom('Esse código é de uma versão antiga do Telão. Peçam para todo mundo atualizar o app.'), 8000);
  });
  conn.on('data', (data) => {
    if (!current()) return;
    if (Telao.isKickedMessage(data)) return endRoom('Você foi removido da sala.');
    if (data?.type === 'host-left') return lost(); // the room host is leaving: start the handoff now
    const kicked = Telao.parseKickNotice(data);
    if (kicked) return broadcaster?.kick(kicked);
    const snap = Telao.parseRoomMessage(data, r.code);
    if (!snap) return;
    gotRoom = true;
    r.last = snap;
    r.dead.clear(); // a fresh list: screens that failed may be back (or are gone from it)
    // New room host after a handoff: tell it again that we are sharing.
    if (broadcaster && !snap.sharers.some((s) => s.id === r.peer.id)) announceShare();
    renderRoom();
  });
  const lost = () => {
    if (!current()) return;
    r.conn = null;
    if (opened) hostLost(r);
    else retryOrEnd(r);
  };
  conn.on('close', lost);
  conn.on('error', lost);
  Telao.watchConnection(conn.peerConnection, lost, 5000);
}

// The room host isn't reachable (yet): keep trying while a handoff is under way, else give up.
function retryOrEnd(r) {
  if (room !== r) return;
  r.conn = null;
  if (Date.now() < r.retryUntil) {
    setTimeout(() => room === r && !r.conn && connectRoom(r, r.retryUntil - Date.now()), 1000);
    return;
  }
  endRoom(r.last ? 'A sala terminou.' : Telao.errorMessage('peer-unavailable'));
}

// The room host left or dropped: the oldest member takes over, everyone else reconnects.
async function hostLost(r) {
  const next = Telao.nextHost(r.last);
  if (!next) return endRoom('A sala terminou.');
  setStatus('Trocando de anfitrião…', true);
  // Sharers re-announce to the new host one by one: keep watching meanwhile.
  r.settleUntil = Date.now() + 15000;
  r.settleHost = r.last.hostId;
  if (next === r.peer.id && !r.host) {
    try {
      await hostRoom(r, 15000, r.last);
    } catch (err) {
      // Id still taken = someone still hosts it (we only lost our own link): just reconnect.
      if (err.type !== 'unavailable-id') return room === r && endRoom(`Não consegui assumir a sala. ${reason(err)}`);
    }
  }
  if (room === r) connectRoom(r, 20000);
}

function peerError(r, err) {
  if (room !== r) return;
  if (err.type === 'peer-unavailable') {
    const target = String(err.message).split(' ').pop(); // "Could not connect to peer <id>"
    if (target === Telao.peerIdFor(r.code)) return retryOrEnd(r);
    if (target === r.watching?.peerId) {
      r.dead.add(target);
      stopWatching(r);
      renderRoom();
    }
    return;
  }
  // Once in, a signaling-server blip doesn't affect the P2P connections: keep going.
  if (!r.last) endRoom(Telao.errorMessage(err.type));
}

function announceShare() {
  const conn = room?.conn;
  if (!conn?.open) return;
  try {
    conn.send(broadcaster ? { type: 'share', peerId: broadcaster.peer.id, label: broadcaster.label } : { type: 'unshare' });
  } catch {
    // the room host is changing; the next room list makes us announce again
  }
}

function watchSharer(r, peerId) {
  stopWatching(r);
  const conn = r.peer.connect(peerId, { metadata: { name: r.name } });
  r.watching = { peerId, conn, call: null };
  conn.on('close', () => {
    if (r.watching?.conn !== conn) return;
    r.dead.add(peerId); // don't reconnect to it until a newer room list says it still shares
    stopWatching(r);
    renderRoom();
  });
}

function stopWatching(r) {
  const w = r.watching;
  r.watching = null;
  if (!w) return;
  w.call?.close();
  w.conn.close();
  $('remote').srcObject = null;
}

function answerCall(r, call) {
  // Only the screen we chose may call us (an old 0.5 broadcast on the room id would, too).
  if (room !== r || call.peer !== r.watching?.peerId) return call.close();
  r.watching.call = call;
  call.answer(undefined, { sdpTransform: Telao.tuneSdp }); // receive-only; ask for stereo sound
  // The sharer's app died: PeerJS may never say so. (peerConnection exists only after answer().)
  Telao.watchConnection(call.peerConnection, () => r.watching?.call === call && (r.dead.add(call.peer), stopWatching(r), renderRoom()), 5000);
  call.on('stream', (stream) => {
    if (r.watching?.call !== call) return;
    for (const rec of call.peerConnection.getReceivers()) {
      if ('jitterBufferTarget' in rec) rec.jitterBufferTarget = 0; // lowest latency the browser allows
    }
    $('remote').srcObject = stream;
    renderRoom();
  });
}

const chipText = (s, me) => `${s.id === me ? 'Você' : s.name}${s.label ? ` · ${s.label}` : ''}`;

// Draws the room from the latest room list and picks what to watch.
function renderRoom() {
  const r = room;
  const snap = r?.last;
  const me = r?.peer?.id;
  const sharers = snap?.sharers ?? [];
  const others = sharers.filter((s) => s.id !== me);
  const listed = r?.watching && others.some((s) => s.peerId === r.watching.peerId);
  if (listed && snap.hostId !== r.settleHost) r.settleUntil = 0; // the new host lists it again
  if (r?.watching && snap && Date.now() > r.settleUntil && !listed) stopWatching(r);
  const next = others.find((s) => !r.dead.has(s.peerId));
  if (r?.peer && !r.watching && next) watchSharer(r, next.peerId);

  const watched = others.find((s) => s.peerId === r?.watching?.peerId);
  $('sharer-list').replaceChildren(
    ...sharers.map((s) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'chip';
      btn.dataset.peer = s.peerId;
      btn.textContent = chipText(s, me); // never innerHTML: names come from other machines
      btn.setAttribute('aria-pressed', String(s.id === me ? !watched : s === watched)); // our own chip is "on" while the stage shows our screen
      if (s.id === me) btn.disabled = true;
      else
        btn.addEventListener('click', () => {
          if (room !== r || r.watching?.peerId === s.peerId) return;
          watchSharer(r, s.peerId);
          renderRoom();
        });
      li.append(btn);
      return li;
    }),
  );
  const mine = Boolean(broadcaster);
  $('share-start').hidden = !r || mine;
  // The big orange button only while the stage is empty; with a screen on, it is a quiet action.
  $('share-start').classList.toggle('primary', sharers.length === 0);
  $('share-start').classList.toggle('secondary', sharers.length > 0);
  $('my-live').hidden = !mine;
  $('self').hidden = !mine;
  $('self').classList.toggle('pip', Boolean(watched)); // watching a friend too: our screen shrinks to a corner

  const playing = Boolean($('remote').srcObject);
  $('stage-empty').hidden = playing || !r || (mine && !watched);
  $('stage-empty').textContent = watched ? `Conectando à tela de ${watched.name}…` : 'Ninguém está compartilhando. Clique em "Compartilhar minha tela".';
  if (r?.conn?.open && snap) setStatus(playing && watched ? `Assistindo ${watched.name}` : 'Na sala');
  renderMembers(r, snap?.members ?? []);
  renderViewers(); // the × beside a viewer needs the room list
  autoHide.allowed = Boolean(r) && playing && Boolean(watched);
  $('room').classList.toggle('theater', autoHide.allowed); // the video takes the whole window, bars float over it
  wake();
}

// Who is in the room; the room host can remove people.
function renderMembers(r, members) {
  setLabel($('audience-toggle'), `Na sala (${members.length})`);
  const panel = $('audience-panel');
  const known = new Set([...panel.children].map((li) => li.dataset.peer));
  const me = r?.peer?.id;
  const amHost = Boolean(r?.host) && r.last?.hostId === me;
  const sharing = new Set((r?.last?.sharers ?? []).map((s) => s.id)); // their dot is the on-air red
  panel.replaceChildren(
    ...members.map((member) => {
      const { id, name } = member;
      const li = document.createElement('li');
      li.dataset.peer = id;
      if (known.has(id)) li.classList.add('stay');
      li.classList.toggle('sharing', sharing.has(id));
      const label = document.createElement('span');
      label.textContent = `${name}${id === me ? ' (você)' : ''}${id === r?.last?.hostId ? ' · anfitrião' : ''}`;
      li.append(label);
      if (amHost && id !== me) li.append(kickButton(member));
      return li;
    }),
  );
}

function toggleAudience(open = $('audience-panel').hidden) {
  $('audience-panel').hidden = !open;
  $('audience-toggle').setAttribute('aria-expanded', String(open));
  pref.set('audience', open ? '1' : '');
}

// Leaves everything; the room view stays with the message so people see why it ended.
function endRoom(message = '') {
  const r = room;
  if (!r) return;
  if (broadcaster) stopBroadcast(); // while room is set, so the unshare still goes out
  room = null;
  stopWatching(r);
  if (!$('picker').hidden) show('room'); // e.g. removed while choosing a screen: show why
  r.host?.stop();
  try {
    if (r.conn?.open) r.conn.send({ type: 'leave' });
  } catch {
    // the room host is gone already
  }
  setTimeout(() => r.peer?.destroy(), 300); // let the goodbye go out first
  // With a reason, the stage says it with a way out; the status line keeps it for screen readers.
  $('room').classList.toggle('ended', Boolean(message));
  $('room-ended').hidden = !message;
  $('room-ended-text').textContent = message;
  setStatus(message);
  renderRoom();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (message && !$('room').hidden) $('room-ended-back').focus();
}

function leaveRoom() {
  endRoom();
  show('home');
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else $('stage').requestFullscreen().catch(() => {});
}

function applyVolume() {
  const remote = $('remote');
  const level = Number($('volume').value);
  remote.volume = level / 100;
  const silent = remote.muted || level === 0;
  $('mute').setAttribute('aria-pressed', String(remote.muted));
  setIcon($('mute'), silent ? 'i-volume-x' : 'i-volume');
  setIcon($('sound-toggle'), silent ? 'i-volume-x' : 'i-volume');
  pref.set('volume', level);
  pref.set('muted', remote.muted ? '1' : '');
}

// Where the viewer hears the broadcast (headset vs speakers). '' = Windows default output.
// The choice is saved only when the user makes it, so a headset that is unplugged today is
// still preferred the next time it shows up.
async function applySink(save = false) {
  const id = $('sink').value;
  try {
    await $('remote').setSinkId(id);
    if (save) pref.set('sink', id);
  } catch (err) {
    console.warn('could not switch output', err);
    $('sink').value = $('remote').sinkId || '';
  }
}

// ---------- updates ----------
// The installed app downloads new versions in the background; the user picks when to restart.
let readyVersion = '';
let confirmLive = false;
window.desktop.onUpdateReady((version) => {
  readyVersion = version;
  confirmLive = false;
  $('update-text').textContent = `Telão ${version} está pronto para instalar.`;
  $('update-install').textContent = 'Reiniciar e atualizar';
  $('update-banner').hidden = false;
});
$('update-install').addEventListener('click', async () => {
  // Live right now? Restarting drops every friend: ask for a second, deliberate click.
  if (room && !confirmLive) {
    confirmLive = true;
    $('update-text').textContent = broadcaster
      ? 'Você está compartilhando: atualizar agora tira a sua tela do ar e você da sala.'
      : 'Você está numa sala: atualizar agora tira você dela.';
    $('update-install').textContent = 'Sair e atualizar';
    return;
  }
  $('update-install').disabled = true;
  $('update-text').textContent = 'Instalando… o Telão abre de novo em instantes.';
  try {
    await window.desktop.installUpdate();
  } catch {
    $('update-install').disabled = false;
    confirmLive = false;
    $('update-install').textContent = 'Tentar de novo';
    $('update-text').textContent = `Não consegui instalar o Telão ${readyVersion} agora. Ele tenta de novo quando você fechar o app.`;
  }
});
$('update-later').addEventListener('click', () => ($('update-banner').hidden = true));

// ---------- wiring ----------
$('create-room').addEventListener('click', createRoom);
$('share-start').addEventListener('click', openPicker);
$('picker-refresh').addEventListener('click', openPicker);
$('share-confirm').addEventListener('click', () => picked && pickSource(picked));
$('picker-back').addEventListener('click', () => {
  show(room ? 'room' : 'home');
  switching = false;
  wake(); // the bars may have timed out while the picker was open
});
$('switch-source').addEventListener('click', () => {
  switching = true;
  openPicker();
});
$('audience-toggle').addEventListener('click', () => toggleAudience());
$('stop').addEventListener('click', stopBroadcast);
$('copy').addEventListener('click', copyCode);
$('join-form').addEventListener('submit', joinRoom);
$('leave').addEventListener('click', leaveRoom);
$('fullscreen').addEventListener('click', toggleFullscreen);
$('remote').addEventListener('dblclick', toggleFullscreen);
$('volume').addEventListener('input', () => {
  $('remote').muted = false; // moving the slider means "I want to hear it"
  applyVolume();
});
$('mute').addEventListener('click', () => {
  $('remote').muted = !$('remote').muted;
  applyVolume();
});
$('sink').addEventListener('change', () => applySink(true));
$('mic').addEventListener('change', () => {
  pref.set('mic', $('mic').value);
  syncOptionsSummary();
});
$('output-scope').addEventListener('change', () => pref.set('outputScope', $('output-scope').value));
$('room-ended-back').addEventListener('click', leaveRoom);
popover($('sound-toggle'), $('sound-pop'), () => $('volume'));
popover($('options-toggle'), $('options-pop'), () => document.querySelector('input[name="audio"]:checked'));

// Like a video player: while we watch a friend's screen, the bars fade after 2.5 s without
// the mouse moving. They stay while the mouse or keyboard focus is on them or a popover is open.
const autoHide = { allowed: false, timer: 0 };
function wake() {
  $('room').classList.remove('idle');
  clearTimeout(autoHide.timer);
  if (!autoHide.allowed) return;
  autoHide.timer = setTimeout(() => {
    const busy = !$('sound-pop').hidden || document.querySelector('#room > .bar:hover, #room > .sharers:hover, #room > .bar:has(:focus-visible), #room > .sharers:has(:focus-visible)');
    if (busy) wake();
    else $('room').classList.add('idle');
  }, 2500);
}
let lastMouse = '';
$('room').addEventListener('mousemove', (e) => {
  const at = `${e.clientX},${e.clientY}`; // layout changes can replay a move at the same spot
  if (at !== lastMouse) wake();
  lastMouse = at;
});
$('room').addEventListener('focusin', wake);
$('room').addEventListener('pointerdown', wake);
document.addEventListener('keydown', () => !$('room').hidden && wake());
navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
document.addEventListener('keydown', (e) => {
  if (!$('room').hidden && e.target.tagName !== 'INPUT' && (e.key === 'f' || e.key === 'F') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) toggleFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  const fs = Boolean(document.fullscreenElement);
  if (fs) popovers.forEach((p) => p.close(false)); // an invisible open popover would keep the cursor on
  setLabel($('fullscreen'), fs ? 'Sair da tela cheia (F)' : 'Tela cheia (F)');
  setIcon($('fullscreen'), fs ? 'i-minimize' : 'i-maximize');
});

for (const [key, q] of Object.entries(Telao.QUALITY)) $('quality').add(new Option(q.label, key));
$('quality').value = Object.hasOwn(Telao.QUALITY, pref.get('quality', '')) ? pref.get('quality') : Telao.DEFAULT_QUALITY;
$('quality').addEventListener('change', () => {
  pref.set('quality', $('quality').value);
  syncOptionsSummary();
});
const savedAudio = pref.get('audio', 'none');
if (Object.hasOwn(AUDIO_LABEL, savedAudio)) document.querySelector(`input[name="audio"][value="${savedAudio}"]`).checked = true;
// "De qual saída" only means something for "Som do PC": otherwise it is hidden, not greyed out.
const syncScope = () => {
  $('output-scope').disabled = audioMode() !== 'system';
  $('output-scope').closest('.sub').hidden = audioMode() !== 'system';
};
document.querySelectorAll('input[name="audio"]').forEach((r) =>
  r.addEventListener('change', () => {
    pref.set('audio', audioMode());
    syncScope();
    syncPickerHints();
    syncOptionsSummary();
  }),
);
$('output-scope').value = pref.get('outputScope', 'default') === 'all' ? 'all' : 'default';
syncScope();
syncOptionsSummary();
$('nickname').value = pref.get('nickname', '');
toggleAudience(pref.get('audience', '1') === '1');
$('start-fullscreen').checked = pref.get('fullscreen', '') === '1';
$('volume').value = pref.get('volume', '100');
$('remote').muted = pref.get('muted', '') === '1';
applyVolume();
refreshDevices();
