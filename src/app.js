/* global Peer, Telao */
const $ = (id) => document.getElementById(id);
const views = ['home', 'picker', 'live', 'watch'];
const show = (name) => views.forEach((v) => ($(v).hidden = v !== name));
const pretty = (code) => code.match(/.{1,4}/g).join('-');

let broadcaster = null;
let viewerPeer = null;

async function newPeer(id) {
  const config = { iceServers: await window.desktop.iceServers() };
  return id ? new Peer(id, { config }) : new Peer({ config });
}

// ---------- host ----------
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
      btn.addEventListener('click', () => startBroadcast(s.id));
      grid.append(btn);
    }
  } catch (err) {
    $('picker-error').textContent = `Não consegui listar as telas: ${err.message}`;
  }
}

let starting = false;

async function startBroadcast(sourceId) {
  if (starting || broadcaster) return; // double-click would orphan a capture
  starting = true;
  const audio = $('with-audio').checked;
  let stream;
  let peer;
  let audioFailed = false;
  const code = Telao.createRoomCode();
  const capture = async (withAudio) => {
    await window.desktop.chooseSource(sourceId, withAudio);
    // restrictOwnAudio makes Chromium use Windows process loopback, which works with 7.1 outputs
    // (plain device loopback fails there with AUDCLNT_E_UNSUPPORTED_FORMAT).
    const audio = withAudio && { restrictOwnAudio: true };
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 } }, audio });
  };
  try {
    try {
      stream = await capture(audio);
    } catch (err) {
      // If Windows still refuses system audio, share the video anyway (unless the user denied capture).
      if (!audio || err.name === 'NotAllowedError') throw err;
      audioFailed = true;
      stream = await capture(false);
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

  // PeerJS doesn't reconnect by itself; keep the same code so new friends can still join.
  peer.on('disconnected', () => !peer.destroyed && peer.reconnect());
  broadcaster = new Telao.Broadcaster(peer, stream, {
    onViewers: (n) => ($('viewers').textContent = n ? `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}` : 'Esperando alguém entrar…'),
    onCall: tuneSender,
  });
  peer.on('error', (err) => ($('live-error').textContent = Telao.errorMessage(err.type)));
  video.addEventListener('ended', stopBroadcast); // shared window closed

  $('room-code').textContent = pretty(code);
  $('preview').srcObject = stream;
  $('live-error').textContent = audioFailed
    ? 'Não consegui capturar o som do PC, então a transmissão está só com vídeo. Para tentar com som, pare e comece de novo; se não der, mudar a saída de áudio do Windows para Estéreo costuma resolver.'
    : '';
  show('live');
}

function tuneSender(call) {
  const pc = call.peerConnection;
  pc.addEventListener('connectionstatechange', async () => {
    if (pc.connectionState !== 'connected') return;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      const params = sender.getParameters();
      if (!params.encodings?.length) continue;
      params.encodings[0].maxBitrate = 8_000_000; // ~8 Mbps per friend; mesh, so upload = 8 × friends
      // No degradationPreference: 'maintain-framerate' pinned viewers at 480x270 in the smoke test.
      await sender.setParameters(params).catch((err) => console.warn('maxBitrate not applied', err));
    }
  });
}

function stopBroadcast() {
  broadcaster?.stop();
  broadcaster = null;
  $('preview').srcObject = null;
  show('home');
}

// ---------- viewer ----------
async function watch(event) {
  event.preventDefault();
  const code = Telao.normalizeRoomCode($('code').value);
  if (!code) {
    $('home-error').textContent = `O código tem ${Telao.CODE_LEN} letras e números. Confira e tente de novo.`;
    return;
  }
  $('home-error').textContent = '';
  $('watch-status').textContent = 'Conectando…';
  show('watch');
  const startFs = $('start-fullscreen').checked;
  try {
    localStorage.setItem('telao.fullscreen', startFs ? '1' : '');
  } catch {
    // storage unavailable: preference just isn't remembered
  }
  // Must run inside the submit gesture; the video shows black until the stream arrives.
  if (startFs) $('remote').requestFullscreen().catch(() => {});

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
    const conn = peer.connect(Telao.peerIdFor(code));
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
document.addEventListener('keydown', (e) => {
  if (!$('watch').hidden && (e.key === 'f' || e.key === 'F') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) toggleFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').textContent = document.fullscreenElement ? 'Sair da tela cheia (F)' : 'Tela cheia (F)';
});
try {
  $('start-fullscreen').checked = localStorage.getItem('telao.fullscreen') === '1';
} catch {
  // storage unavailable: default unchecked
}
