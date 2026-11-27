/* global Peer, Telao */
const $ = (id) => document.getElementById(id);
const views = ['home', 'picker', 'live', 'watch'];
const show = (name) => views.forEach((v) => ($(v).hidden = v !== name));
const pretty = (code) => code.match(/.{1,4}/g).join('-');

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

// ---------- host ----------
const AUDIO_LABEL = { none: 'sem som', window: 'som só da janela', system: 'som do PC inteiro' };
const audioMode = () => document.querySelector('input[name="audio"]:checked')?.value || 'none';

async function openPicker() {
  $('home-error').textContent = '';
  $('picker-error').textContent = '';
  show('picker');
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
      btn.addEventListener('click', () => startBroadcast(s));
      grid.append(btn);
    }
  } catch (err) {
    $('picker-error').textContent = `Não consegui listar as telas: ${err.message}`;
  }
}

let starting = false;

async function startBroadcast(source) {
  if (starting || broadcaster) return; // double-click would orphan a capture
  const mode = audioMode();
  if (mode === 'window' && source.screen) {
    $('picker-error').textContent = 'Para levar só o som da janela, escolha a janela do jogo (não a tela inteira).';
    return;
  }
  starting = true;
  const quality = Telao.qualityFor($('quality').value);
  let stream;
  let peer;
  let audioFailed = false;
  const code = Telao.createRoomCode();
  const capture = async (m) => {
    await window.desktop.chooseSource(source.id, m);
    // restrictOwnAudio makes Chromium use Windows process loopback, which works with 7.1 outputs
    // (plain device loopback fails there with AUDCLNT_E_UNSUPPORTED_FORMAT).
    const audio = m !== 'none' && { restrictOwnAudio: true };
    const fps = { ideal: quality.fps, max: quality.fps };
    return navigator.mediaDevices.getDisplayMedia({ video: { width: { max: quality.width }, height: { max: quality.height }, frameRate: fps }, audio });
  };
  try {
    try {
      stream = await capture(mode);
    } catch (err) {
      // If Windows refuses the audio, share the video anyway (unless the user denied capture).
      if (mode === 'none' || err.name === 'NotAllowedError') throw err;
      audioFailed = true;
      stream = await capture('none');
    }
    peer = await newPeer(Telao.peerIdFor(code));
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    $('picker-error').textContent = `Não consegui começar a transmissão: ${err.message}`;
    return;
  } finally {
    starting = false;
  }
  const [video] = stream.getVideoTracks();
  video.contentHint = 'motion'; // games: keep frame rate, drop resolution under pressure
  // Enforce the chosen size even if the capture ignored the request constraints (aspect ratio is kept).
  await video
    .applyConstraints({ width: { max: quality.width }, height: { max: quality.height }, frameRate: { max: quality.fps } })
    .catch((err) => console.warn('quality constraints not applied', err));

  // PeerJS doesn't reconnect by itself; keep the same code so new friends can still join.
  peer.on('disconnected', () => !peer.destroyed && peer.reconnect());
  broadcaster = new Telao.Broadcaster(peer, stream, {
    onViewers: renderViewers,
    onCall: (call) => tuneSender(call, quality.kbps),
  });
  peer.on('error', (err) => ($('live-error').textContent = Telao.errorMessage(err.type)));
  video.addEventListener('ended', stopBroadcast); // shared window closed

  $('room-code').textContent = pretty(code);
  $('live-info').textContent = `${quality.label} · ${AUDIO_LABEL[audioFailed ? 'none' : mode]}`;
  $('preview').srcObject = stream;
  $('live-error').textContent = audioFailed
    ? mode === 'window'
      ? 'Não consegui capturar o som dessa janela, então a transmissão está só com vídeo. Pare e tente "Todo o som do PC".'
      : 'Não consegui capturar o som do PC, então a transmissão está só com vídeo. Para tentar com som, pare e comece de novo; se não der, mudar a saída de áudio do Windows para Estéreo costuma resolver.'
    : '';
  renderViewers([]);
  show('live');
}

function renderViewers(names) {
  const n = names.length;
  $('viewers').textContent = n ? `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}` : 'Esperando alguém entrar…';
  $('viewer-list').replaceChildren(
    ...names.map((name) => {
      const li = document.createElement('li');
      li.textContent = name; // never innerHTML: names come from other machines
      return li;
    }),
  );
}

function tuneSender(call, kbps) {
  const pc = call.peerConnection;
  pc.addEventListener('connectionstatechange', async () => {
    if (pc.connectionState !== 'connected') return;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      const params = sender.getParameters();
      if (!params.encodings?.length) continue;
      params.encodings[0].maxBitrate = kbps * 1000; // per friend; mesh, so upload = kbps × friends
      // No degradationPreference: 'maintain-framerate' pinned viewers at 480x270 in the smoke test.
      await sender.setParameters(params).catch((err) => console.warn('maxBitrate not applied', err));
    }
  });
}

function stopBroadcast() {
  broadcaster?.stop();
  broadcaster = null;
  $('preview').srcObject = null;
  $('room-code').textContent = '';
  renderViewers([]);
  show('home');
}

// ---------- viewer ----------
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
  $('watch-status').textContent = 'Conectando…';
  show('watch');
  const startFs = $('start-fullscreen').checked;
  pref.set('fullscreen', startFs ? '1' : '');
  // Must run inside the submit gesture; the video shows black until the stream arrives.
  if (startFs) $('remote').requestFullscreen().catch((err) => console.warn('fullscreen refused:', err.message));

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
  });
  peer.on('call', (call) => {
    call.answer(); // receive-only
    call.on('stream', (stream) => {
      for (const r of call.peerConnection.getReceivers()) {
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0; // lowest latency the browser allows
      }
      $('remote').srcObject = stream;
      $('watch-status').textContent = 'Assistindo';
    });
  });
  // Once video flows, a signaling-server blip ('network') doesn't affect the P2P stream: keep watching.
  peer.on('error', (err) => peer === viewerPeer && !$('remote').srcObject && endWatch(Telao.errorMessage(err.type)));
}

// Leave fullscreen so the viewer actually sees why the screen went black.
function endWatch(message) {
  $('watch-status').textContent = message;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else $('remote').requestFullscreen().catch(() => {});
}

function leave() {
  if (viewerPeer instanceof Peer) viewerPeer.destroy();
  viewerPeer = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('remote').srcObject = null;
  show('home');
}

function applyVolume() {
  const remote = $('remote');
  const level = Number($('volume').value);
  remote.volume = level / 100;
  $('mute').setAttribute('aria-pressed', String(remote.muted));
  $('mute').textContent = remote.muted ? 'Som desligado' : 'Mudo';
  pref.set('volume', level);
  pref.set('muted', remote.muted ? '1' : '');
}

// ---------- wiring ----------
$('go-host').addEventListener('click', openPicker);
$('picker-refresh').addEventListener('click', openPicker);
$('picker-back').addEventListener('click', () => show('home'));
$('stop').addEventListener('click', stopBroadcast);
$('copy').addEventListener('click', () => navigator.clipboard.writeText($('room-code').textContent));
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
document.addEventListener('keydown', (e) => {
  if (!$('watch').hidden && (e.key === 'f' || e.key === 'F') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) toggleFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').textContent = document.fullscreenElement ? 'Sair da tela cheia (F)' : 'Tela cheia (F)';
});

for (const [key, q] of Object.entries(Telao.QUALITY)) $('quality').add(new Option(q.label, key));
$('quality').value = Object.hasOwn(Telao.QUALITY, pref.get('quality', '')) ? pref.get('quality') : Telao.DEFAULT_QUALITY;
$('quality').addEventListener('change', () => pref.set('quality', $('quality').value));
const savedAudio = pref.get('audio', 'none');
if (Object.hasOwn(AUDIO_LABEL, savedAudio)) document.querySelector(`input[name="audio"][value="${savedAudio}"]`).checked = true;
document.querySelectorAll('input[name="audio"]').forEach((r) => r.addEventListener('change', () => pref.set('audio', audioMode())));
$('nickname').value = pref.get('nickname', '');
$('start-fullscreen').checked = pref.get('fullscreen', '') === '1';
$('volume').value = pref.get('volume', '100');
$('remote').muted = pref.get('muted', '') === '1';
applyVolume();
