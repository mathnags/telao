/* global Peer, Telao */
const $ = (id) => document.getElementById(id);
const views = ['home', 'picker', 'live', 'watch'];
const show = (name) => views.forEach((v) => ($(v).hidden = v !== name));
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
let viewerPeer = null;

async function newPeer(id) {
  const config = { iceServers: await window.desktop.iceServers() };
  return id ? new Peer(id, { config }) : new Peer({ config });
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
  ]).then(() => applySink());

// ---------- host ----------
const AUDIO_LABEL = { none: 'sem som', window: 'som só da janela', system: 'som do PC' };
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
  $('home-error').textContent = '';
  $('picker-error').textContent = '';
  $('picker-title').textContent = switching ? 'Trocar o que você está mostrando' : 'O que você quer mostrar?';
  show('picker');
  refreshDevices();
  const grid = $('sources');
  grid.replaceChildren();
  try {
    const list = await window.desktop.listSources();
    for (const s of list) {
      const btn = document.createElement('button');
      btn.className = 'source';
      if (s.screen) btn.dataset.screen = '';
      const img = document.createElement('img');
      img.src = s.thumb;
      img.alt = '';
      const label = document.createElement('span');
      label.textContent = s.screen ? `Tela inteira — ${s.name}` : s.name;
      btn.append(img, label);
      btn.addEventListener('click', () => pickSource(s));
      grid.append(btn);
    }
  } catch (err) {
    $('picker-error').textContent = `Não consegui listar as telas: ${err.message}`;
  }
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
  if (!audio.length) audio.push(...ctx().createMediaStreamDestination().stream.getAudioTracks()); // silent
  try {
    const stream = buildOutgoing(video, audio);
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
  show('live');
}

let starting = false;

async function pickSource(source) {
  if (starting) return; // double-click would orphan a capture
  const mode = audioMode();
  if (mode === 'window' && source.screen) {
    $('picker-error').textContent = 'Para levar só o som da janela, escolha a janela do jogo (não a tela inteira).';
    return;
  }
  starting = true;
  try {
    if (switching && broadcaster) await switchSource(source, mode);
    else if (!broadcaster) await startBroadcast(source, mode);
  } finally {
    starting = false;
  }
}

async function startBroadcast(source, mode) {
  const quality = Telao.qualityFor($('quality').value);
  const code = Telao.createRoomCode();
  let captured;
  let peer;
  try {
    captured = await captureSource(source, mode, quality);
    peer = await newPeer(Telao.peerIdFor(code));
  } catch (err) {
    releaseAll(captured?.stream);
    $('picker-error').textContent = `Não consegui começar a transmissão: ${err.message}`;
    return;
  }
  currentQuality = quality;
  // PeerJS doesn't reconnect by itself; keep the same code so new friends can still join.
  peer.on('disconnected', () => !peer.destroyed && peer.reconnect());
  broadcaster = new Telao.Broadcaster(peer, captured.stream, { onViewers: (_names, entries) => renderViewers(entries), onCall: tuneSender });
  peer.on('error', (err) => ($('live-error').textContent = Telao.errorMessage(err.type)));
  $('room-code').textContent = pretty(code);
  renderViewers([]);
  showLive(source, mode, quality, captured);
}

// Same room, same friends: capture the new source and swap tracks on every connection.
async function switchSource(source, mode) {
  const quality = Telao.qualityFor($('quality').value);
  let captured;
  try {
    captured = await captureSource(source, mode, quality);
  } catch (err) {
    $('picker-error').textContent = `Não consegui trocar (${err.message}). A transmissão continua como estava.`;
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
  showLive(source, mode, quality, captured);
}

// Host list: each name is a chip with a button to remove that person from the room.
function renderViewers(entries) {
  const n = entries.length;
  $('viewers').querySelector('span').textContent = n
    ? `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}`
    : 'Ninguém ainda. Manda o código no Discord.';
  const list = $('viewer-list');
  const known = new Set([...list.children].map((li) => li.dataset.peer));
  list.replaceChildren(
    ...entries.map(({ id, name }) => {
      const li = document.createElement('li');
      li.dataset.peer = id;
      if (known.has(id)) li.classList.add('stay');
      const label = document.createElement('span');
      label.textContent = name; // never innerHTML: names come from other machines
      const kick = document.createElement('button');
      kick.className = 'kick';
      kick.setAttribute('aria-label', `Remover ${name} da sala`);
      kick.title = `Remover ${name} da sala`;
      kick.innerHTML = '<svg aria-hidden="true" focusable="false" class="icon"><use href="#i-x" /></svg>'; // static markup only
      kick.addEventListener('click', () => broadcaster?.kick(id));
      li.append(label, kick);
      return li;
    }),
  );
}

// Only names that just arrived get the entrance animation; the rest stay put.
function fillNames(list, names) {
  const known = new Set([...list.children].map((li) => li.textContent));
  list.replaceChildren(
    ...names.map((name) => {
      const li = document.createElement('li');
      li.textContent = name; // never innerHTML: names come from other machines
      if (known.has(name)) li.classList.add('stay');
      return li;
    }),
  );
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

function stopBroadcast() {
  const stream = broadcaster?.stream;
  broadcaster?.stop();
  releaseSources(stream); // mic and raw capture behind the mix
  broadcaster = null;
  switching = false;
  $('preview').srcObject = null;
  $('diag').open = false; // its toggle handler stops the stats timer
  diagPrev = { call: null, stats: new Map() };
  $('room-code').textContent = '';
  renderViewers([]);
  show('home');
}

// Hiding our own preview saves decoding and drawing it; what friends receive is unchanged.
function applyPreview() {
  const off = pref.get('preview', '') === 'off';
  $('preview').hidden = off;
  $('preview').srcObject = off ? null : (broadcaster?.stream ?? null);
  setLabel($('preview-toggle'), off ? 'Mostrar preview' : 'Ocultar preview');
  $('preview-toggle').setAttribute('aria-pressed', String(off));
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
    } else {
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

// ---------- viewer ----------
function setStatus(text, connecting = false) {
  $('watch-status').textContent = text;
  $('watch-status').classList.toggle('connecting', connecting);
}

async function watch(event) {
  event.preventDefault();
  const rawName = $('nickname').value.trim();
  if (!rawName) {
    $('home-error').textContent = 'Escolha um apelido para a galera saber quem está assistindo.';
    $('nickname').focus();
    return;
  }
  const code = Telao.normalizeRoomCode($('code').value);
  if (!code) {
    $('home-error').textContent = `O código tem ${Telao.CODE_LEN} letras e números. Confira e tente de novo.`;
    return;
  }
  const name = Telao.sanitizeName(rawName);
  pref.set('nickname', name);
  $('home-error').textContent = '';
  setStatus('Conectando…', true);
  show('watch');
  refreshDevices();
  const startFs = $('start-fullscreen').checked;
  pref.set('fullscreen', startFs ? '1' : '');
  // Must run inside the submit gesture; the video shows black until the stream arrives.
  if (startFs) $('stage').requestFullscreen().catch((err) => console.warn('fullscreen refused:', err.message));

  const attempt = Symbol('watch');
  viewerPeer = attempt; // lets leave() during the await cancel this attempt
  let peer;
  try {
    peer = await newPeer();
  } catch (err) {
    if (viewerPeer === attempt) endWatch(`Não consegui conectar: ${err.message}`);
    return;
  }
  if (viewerPeer !== attempt) return peer.destroy();
  viewerPeer = peer;
  peer.on('open', () => {
    const conn = peer.connect(Telao.peerIdFor(code), { metadata: { name } });
    conn.on('close', () => peer === viewerPeer && endWatch('A transmissão terminou.'));
    conn.on('data', (data) => {
      if (peer !== viewerPeer) return;
      if (Telao.isKickedMessage(data)) {
        viewerPeer = null; // the close that follows must not overwrite this message
        peer.destroy();
        $('remote').srcObject = null;
        return endWatch('Você foi removido da sala por quem está transmitindo.');
      }
      const names = Telao.parseViewersMessage(data);
      if (names) renderAudience(names);
    });
  });
  peer.on('call', (call) => {
    call.answer(undefined, { sdpTransform: Telao.tuneSdp }); // receive-only; ask for stereo sound
    call.on('stream', (stream) => {
      for (const r of call.peerConnection.getReceivers()) {
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0; // lowest latency the browser allows
      }
      $('remote').srcObject = stream;
      setStatus('Assistindo');
    });
  });
  // Once video flows, a signaling-server blip ('network') doesn't affect the P2P stream: keep watching.
  peer.on('error', (err) => peer === viewerPeer && !$('remote').srcObject && endWatch(Telao.errorMessage(err.type)));
}

function renderAudience(names) {
  setLabel($('audience-toggle'), `Quem assiste (${names.length})`);
  fillNames($('audience-panel'), names);
}

function toggleAudience(open = $('audience-panel').hidden) {
  $('audience-panel').hidden = !open;
  $('audience-toggle').setAttribute('aria-expanded', String(open));
  pref.set('audience', open ? '1' : '');
}

// Leave fullscreen so the viewer actually sees why the screen went black.
function endWatch(message) {
  setStatus(message);
  renderAudience([]);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else $('stage').requestFullscreen().catch(() => {});
}

function leave() {
  if (viewerPeer instanceof Peer) viewerPeer.destroy();
  viewerPeer = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('remote').srcObject = null;
  renderAudience([]);
  show('home');
}

function applyVolume() {
  const remote = $('remote');
  const level = Number($('volume').value);
  remote.volume = level / 100;
  const silent = remote.muted || level === 0;
  $('mute').setAttribute('aria-pressed', String(remote.muted));
  setIcon($('mute'), silent ? 'i-volume-x' : 'i-volume');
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
  if (broadcaster && !confirmLive) {
    confirmLive = true;
    $('update-text').textContent = 'Você está transmitindo: atualizar agora encerra a transmissão para todo mundo.';
    $('update-install').textContent = 'Encerrar e atualizar';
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
$('go-host').addEventListener('click', openPicker);
$('picker-refresh').addEventListener('click', openPicker);
$('picker-back').addEventListener('click', () => {
  show(switching && broadcaster ? 'live' : 'home');
  switching = false;
});
$('switch-source').addEventListener('click', () => {
  switching = true;
  openPicker();
});
$('audience-toggle').addEventListener('click', () => toggleAudience());
$('stop').addEventListener('click', stopBroadcast);
$('copy').addEventListener('click', copyCode);
$('join-form').addEventListener('submit', watch);
$('leave').addEventListener('click', leave);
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
$('mic').addEventListener('change', () => pref.set('mic', $('mic').value));
$('output-scope').addEventListener('change', () => pref.set('outputScope', $('output-scope').value));
navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
document.addEventListener('keydown', (e) => {
  if (!$('watch').hidden && (e.key === 'f' || e.key === 'F') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) toggleFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  const fs = Boolean(document.fullscreenElement);
  setLabel($('fullscreen'), fs ? 'Sair da tela cheia (F)' : 'Tela cheia (F)');
  setIcon($('fullscreen'), fs ? 'i-minimize' : 'i-maximize');
});

for (const [key, q] of Object.entries(Telao.QUALITY)) $('quality').add(new Option(q.label, key));
$('quality').value = Object.hasOwn(Telao.QUALITY, pref.get('quality', '')) ? pref.get('quality') : Telao.DEFAULT_QUALITY;
$('quality').addEventListener('change', () => pref.set('quality', $('quality').value));
const savedAudio = pref.get('audio', 'none');
if (Object.hasOwn(AUDIO_LABEL, savedAudio)) document.querySelector(`input[name="audio"][value="${savedAudio}"]`).checked = true;
const syncScope = () => ($('output-scope').disabled = audioMode() !== 'system');
document.querySelectorAll('input[name="audio"]').forEach((r) =>
  r.addEventListener('change', () => {
    pref.set('audio', audioMode());
    syncScope();
  }),
);
$('output-scope').value = pref.get('outputScope', 'default') === 'all' ? 'all' : 'default';
syncScope();
$('nickname').value = pref.get('nickname', '');
toggleAudience(pref.get('audience', '1') === '1');
$('start-fullscreen').checked = pref.get('fullscreen', '') === '1';
$('volume').value = pref.get('volume', '100');
$('remote').muted = pref.get('muted', '') === '1';
applyVolume();
refreshDevices();
