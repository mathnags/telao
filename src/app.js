/* global Peer, Telao */
const $ = (id) => document.getElementById(id);
const views = ['home', 'picker', 'room'];
const popovers = [];
const show = (name) => {
  if (name !== 'home') $('home').classList.remove('intro'); // the home entrance plays once per launch
  views.forEach((v) => ($(v).hidden = v !== name));
  window.scrollTo(0, 0); // a view never opens scrolled to where the last one was left
  popovers.forEach((p) => p.close(false));
  if (name === 'home') syncCodeMeta(); // the room we just left may now be the "last room"
};

// A small popover anchored to its button: Esc, a click outside or tabbing out close it;
// focus moves in on open and goes back to the button on Esc or on the button's own click.
function popover(toggle, pop, firstFocus, { returnFocus = false } = {}) {
  let opener = null; // returnFocus: what had focus on open (the "?" key leaves the button hidden)
  const close = (restoreFocus) => {
    if (pop.hidden) return;
    pop.hidden = true;
    pop.dispatchEvent(new Event('close'));
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) (returnFocus && opener?.isConnected ? opener : toggle).focus();
  };
  toggle.addEventListener('click', () => {
    if (!pop.hidden) return close(true);
    opener = document.activeElement;
    pop.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    pop.dispatchEvent(new Event('open'));
    firstFocus().focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || pop.hidden) return;
    e.preventDefault();
    close(true);
  });
  document.addEventListener('pointerdown', (e) => !pop.contains(e.target) && !toggle.contains(e.target) && close(false));
  pop.addEventListener('focusout', (e) => e.relatedTarget && !pop.contains(e.relatedTarget) && e.relatedTarget !== toggle && close(false));
  const handle = { close, get isOpen() { return !pop.hidden; } };
  popovers.push(handle);
  return handle;
}
const pretty = (code) => code.match(/.{1,4}/g).join('-');
const setIcon = (button, id) => button.querySelector('use').setAttribute('href', `#${id}`);
const setLabel = (button, text) => (button.querySelector('.label').textContent = text);
// A button doing something slow: disabled, announced as busy, and wearing `text` until released.
const setBusy = (button, text) => {
  button.disabled = Boolean(text);
  button.setAttribute('aria-busy', String(Boolean(text)));
  setLabel(button, text ?? button.dataset.label);
};
for (const b of document.querySelectorAll('#join-submit, #create-room, #share-confirm')) b.dataset.label = b.querySelector('.label').textContent;
// Short announcements for screen readers (an armed button's new words are not read on their own).
const announce = (text) => ($('sr-live').textContent = text);
// Two-step confirmation like #update-install: the first click asks (the button's own words change
// and it turns red for 4 s, a thin bar emptying; `ask` may be a function), the second one, not within 350 ms
// of the first (a double click), does it. The time does not run out while the button has keyboard focus.
function confirmTwice(button, ask, confirm, needed = () => true) {
  let armedAt = 0;
  let timer;
  const disarm = () => {
    if (!armedAt) return;
    armedAt = 0;
    clearTimeout(timer);
    setLabel(button, button.dataset.label);
    button.classList.remove('confirming');
    announce('');
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => (button.matches(':focus-visible') ? wait() : disarm()), 4000);
  };
  button.dataset.label = button.querySelector('.label').textContent;
  button.addEventListener('click', () => {
    if (!needed()) return confirm();
    if (!armedAt) {
      armedAt = Date.now();
      const words = typeof ask === 'function' ? ask() : ask;
      setLabel(button, words);
      announce(words);
      button.classList.add('confirming');
      wait();
    } else if (Date.now() - armedAt > 350) {
      disarm();
      confirm();
    }
  });
  // Leaving the button hands the full 4 s back to the (restarted) bar.
  button.addEventListener('blur', () => armedAt && wait());
  return disarm;
}
// One queue at the bottom of the stage, one message at a time: a warning beats a quick message,
// which beats the first-time tip. A tip that loses to something else is dropped, not postponed.
const queue = { notice: false, toast: false, tip: false };
function syncNotices() {
  if (queue.notice || queue.toast) queue.tip = false;
  $('live-notice').hidden = !queue.notice;
  $('toast').hidden = !queue.toast || queue.notice;
  $('first-tip').hidden = !queue.tip;
}
// A quiet message for 5 s.
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  queue.toast = true;
  syncNotices();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ((queue.toast = false), syncNotices()), 5000);
}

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
    fillDevices($('camera-device'), 'videoinput', pref.get('camera', ''), 'Câmera'),
  ]).then(() => {
    syncOptionsSummary();
    return applySink();
  });

// ---------- host ----------
const AUDIO_LABEL = { none: 'sem som', window: 'som só da janela', system: 'som do\u00a0PC' }; // no line break before "PC"
const WINDOW_SOUND_NEEDS_WINDOW = 'Com tela inteira não dá para levar só o som da janela.';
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
  return err.type ? err.message : 'Não consegui abrir a conexão. Confira a internet e tente de novo.';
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

// keep: "Atualizar lista" keeps the current pick when that same source is still listed.
async function openPicker(keep = false) {
  const keptName = keep && picked ? pickedKey() : '';
  $('picker-error').textContent = '';
  $('picker-title').textContent = switching ? 'Trocar o que você está mostrando' : 'O que você quer mostrar?';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); // the picker lives outside the stage
  show('picker');
  refreshDevices();
  for (const id of ['screens', 'windows']) {
    $(id).replaceChildren();
    $(`${id}-group`).hidden = true;
  }
  picked = null;
  pickedName = '';
  syncPickerHints();
  let restore = null;
  let kept = null;
  try {
    const list = await window.desktop.listSources();
    const baseCount = new Map();
    for (const s of list) baseCount.set(s.name, (baseCount.get(s.name) ?? 0) + 1);
    const saved = pref.get('source', '');
    const seen = new Map(); // two windows with the same title get " (2)", " (3)"
    for (const s of list) {
      const n = (seen.get(s.name) ?? 0) + 1;
      seen.set(s.name, n);
      const name = n > 1 ? `${s.name} (${n})` : s.name;
      const btn = document.createElement('button');
      btn.className = 'source';
      btn.title = name; // full name when the label is cut off
      btn.dataset.name = name;
      if (s.screen) btn.dataset.screen = '';
      const img = document.createElement('img');
      img.src = s.thumb;
      img.alt = '';
      const frame = document.createElement('span');
      frame.className = 'thumb'; // clips the hover zoom
      frame.append(img);
      const label = document.createElement('span');
      label.textContent = name;
      btn.append(frame, label);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => selectSource(btn, s, label.textContent));
      // Double click = select and share (a click only selects).
      btn.addEventListener('dblclick', () => {
        selectSource(btn, s, label.textContent);
        if (!conflict()) pickSource(s);
      });
      const select = () => selectSource(btn, s, label.textContent);
      if (keptName && name === keptName) kept = select;
      // Only a screen with an unambiguous name is remembered (window titles stay off the disk).
      else if (s.screen && n === 1 && baseCount.get(s.name) === 1 && name === saved) restore = select;
      const group = s.screen ? 'screens' : 'windows';
      $(group).append(btn);
      $(`${group}-group`).hidden = false;
    }
    (kept ?? restore)?.();
  } catch (err) {
    console.warn('could not list sources', err);
    $('picker-error').textContent = 'Não consegui listar as telas e janelas. Toque em "Atualizar lista" para tentar de novo.';
  }
}

// A whole screen cannot give "only this window's sound": sharing is blocked until one side changes.
const pickedKey = () => $('sources').querySelector('.source[aria-pressed="true"]')?.dataset.name ?? '';
const conflict = () => audioMode() === 'window' && Boolean(picked?.screen);
// The footer says what is picked, or why it cannot be shared; the tip about games only for a window with its own sound.
function syncPickerHints() {
  $('picker-hint').hidden = !(audioMode() === 'window' && picked && !picked.screen);
  const bad = conflict();
  $('picked-name').textContent = bad ? WINDOW_SOUND_NEEDS_WINDOW : pickedName || 'Escolha uma tela ou janela acima.';
  $('picked-name').classList.toggle('invalid', bad);
  $('picked-name').classList.toggle('muted', !pickedName); // a choice reads in full text colour
  $('use-system-sound').hidden = !bad;
  $('picker').classList.toggle('conflict', bad);
  $('share-confirm').disabled = !picked || bad || starting;
}
// One line on each footer button: the sound (and mic) chosen, and the quality.
function syncOptionsSummary() {
  const sound = AUDIO_LABEL[audioMode()];
  $('audio-summary').textContent = [sound[0].toUpperCase() + sound.slice(1), ...($('mic').value ? ['microfone'] : [])].join(' · ');
  const q = Telao.qualityFor($('quality').value);
  $('quality-summary').textContent = q.auto ? 'Automático' : `${q.height}p · ${q.fps} fps`;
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

// What the warning's button does after opening the picker in "switch" mode: [button words, preparation].
const FIXES = {
  switch: ['Trocar o que mostrar', () => {}],
  system: ['Usar som do PC', () => {
    const radio = document.querySelector('input[name="audio"][value="system"]');
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
  }],
  mic: ['Escolher microfone', () => {
    $('audio-toggle').click(); // openPicker closed every popover synchronously; this one stays open
    $('mic').focus();
  }],
};
// The words, and the fix of the first problem that has one (the sound before the microphone).
function captureWarning(mode, { audioFailed, micFailed }) {
  const parts = [];
  let fix = null;
  if (audioFailed) {
    fix = mode === 'window' ? 'system' : 'switch';
    parts.push(
      mode === 'window'
        ? 'Não consegui capturar o som dessa janela: use "Trocar o que mostrar" e escolha "Som do PC".'
        : 'Não consegui capturar o som do PC: tente trocar de novo; se não der, mudar a saída de áudio do Windows para Estéreo costuma resolver.',
    );
  }
  if (micFailed) {
    fix ??= 'mic';
    parts.push('Não consegui abrir o microfone escolhido (ele pode estar desconectado ou em uso).');
  }
  return { text: parts.join(' '), fix };
}

function showLive(source, mode, quality, captured) {
  const sound = captured.audioFailed ? 'sem som' : mode === 'system' && $('output-scope').value === 'all' ? 'som de todas as saídas' : AUDIO_LABEL[mode];
  const mic = captured.micLabel ? ` · microfone: ${captured.micLabel}` : '';
  $('live-info').textContent = `${source.screen ? 'Tela inteira' : source.name} · ${quality.label} · ${sound}${mic}`;
  broadcaster.screen = Boolean(source.screen);
  applyPreview();
  const warning = captureWarning(mode, captured);
  setLiveError(warning.text, { warn: true, fix: warning.fix });
  firstTip('host');
  const [video] = captured.stream.getVideoTracks();
  // Shared window closed: stop only if it is still the source being broadcast.
  video.addEventListener('ended', () => broadcaster?.stream.getVideoTracks()[0] === video && stopBroadcast());
  $('live').hidden = false;
  show('room');
  renderRoom();
}
// The notice floats over the stage, visible without scrolling; closing it only hides it.
// warn: something unavailable (microphone, sound): normal text, amber icon, and the button that fixes it
// (`fix`: a key of FIXES). A notice with no fix has no button. Red is for real errors only.
let noticeFix = null;
function setLiveError(text, { warn = false, fix = null } = {}) {
  // role=alert only announces text that changes inside a visible region: show first, fill next frame.
  noticeFix = warn && fix ? fix : null;
  queue.notice = Boolean(text);
  syncNotices();
  $('live-notice').classList.toggle('warn', warn);
  $('live-error').className = warn ? '' : 'error';
  $('live-notice-icon').hidden = !warn;
  $('live-notice-action').hidden = !noticeFix;
  if (noticeFix) $('live-notice-action').textContent = FIXES[noticeFix][0];
  if (!text) $('live-error').textContent = '';
  else requestAnimationFrame(() => ($('live-error').textContent = text));
}
$('live-notice-action').addEventListener('click', () => {
  const [, prepare] = FIXES[noticeFix];
  setLiveError('');
  $('switch-source').click();
  prepare();
});
$('live-notice-close').addEventListener('click', () => setLiveError(''));

// Once per role: the host sees what the room sees, a viewer the keys to know. Remembered, closable, and
// shown only when nothing else is in the queue.
const TIPS = {
  host: ['tip', 'A galera vê esta tela · S trocar · Shift+S parar'],
  viewer: ['tipWatch', 'F tela cheia · 1–9 trocar de tela · ? atalhos'],
};
let tipTimer;
function firstTip(role) {
  const [key, text] = TIPS[role];
  if (pref.get(key, '') || queue.notice || queue.toast) return;
  pref.set(key, '1');
  $('first-tip-text').textContent = text;
  queue.tip = true;
  syncNotices();
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => ((queue.tip = false), syncNotices()), 15000);
}
$('first-tip-close').addEventListener('click', () => ((queue.tip = false), syncNotices()));

let starting = false;

// A click only selects; "Compartilhar tela" starts (or switches) the share.
let picked = null;
let pickedName = '';
function selectSource(btn, source, name) {
  for (const b of $('sources').querySelectorAll('.source')) b.setAttribute('aria-pressed', String(b === btn));
  picked = source;
  pickedName = name;
  syncPickerHints();
}

async function pickSource(source) {
  if (starting) return; // double-click would orphan a capture
  const mode = audioMode();
  if (mode === 'window' && source.screen) return; // the footer already says why
  starting = true;
  const pickedBtn = $('sources').querySelector('.source[aria-pressed="true"]');
  pref.set('source', source.screen && !/ (d+)$/.test(pickedBtn?.dataset.name ?? '') ? pickedBtn?.dataset.name ?? '' : '');
  setBusy($('share-confirm'), 'Iniciando…'); // the capture takes a moment; no second pick meanwhile
  $('sources').inert = true;
  try {
    if (switching && broadcaster) await switchSource(source, mode);
    else if (!broadcaster) await startBroadcast(source, mode);
  } finally {
    starting = false;
    $('sources').inert = false;
    setBusy($('share-confirm'), null);
    syncPickerHints();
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
  broadcaster.label = source.name;
  peer.on('error', (err) => setLiveError(Telao.errorMessage(err.type)));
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
  b.label = source.name;
  announceShare();
  showLive(source, mode, quality, captured);
}

// Who is watching our screen, as plain text ("Ana · Beto"). Removing people is done in the room panel only.
let viewerNames = [];
let viewersKey = '';
function renderViewers(names = viewerNames) {
  viewerNames = names;
  const n = names.length;
  // The list sits in a live region: rebuild only when what it shows changed, or readers repeat it.
  const key = JSON.stringify(names);
  if (key === viewersKey) return;
  viewersKey = key;
  $('viewers').querySelector('span').textContent = n
    ? `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}`
    : 'Ninguém assistindo ainda';
  $('on-air-text').textContent = n ? `Você está no ar · ${n} assistindo` : 'Você está no ar · esperando a galera…';
  const list = $('viewer-list');
  const known = new Set([...list.children].map((li) => li.textContent));
  list.replaceChildren(
    ...names.map((name) => {
      const li = document.createElement('li');
      li.textContent = name; // never innerHTML: names come from other machines
      if (known.has(name)) li.classList.add('stay'); // only newcomers get the entrance animation
      return li;
    }),
  );
}

// The × asks first ("Remover?" for 4 s); the second click, not a double click, removes.
let armedKick = { id: '', at: 0 };
let armedTimer;
function kickButton({ id, name }) {
  const kick = document.createElement('button');
  const armed = armedKick.id === id;
  kick.className = armed ? 'kick armed' : 'kick';
  kick.setAttribute('aria-label', armed ? `Remover ${name}? Clique de novo para confirmar` : `Remover ${name} da sala`);
  kick.dataset.id = id;
  kick.title = `Remover ${name} da sala`;
  kick.innerHTML = '<svg aria-hidden="true" focusable="false" class="icon"><use href="#i-x" /></svg>'; // static markup only
  if (armed) kick.append('Remover?');
  kick.addEventListener('blur', () => armedKick.id === id && waitKick(id)); // leaving the × hands the 4 s back
  kick.addEventListener('click', () => {
    if (armedKick.id === id) {
      if (Date.now() - armedKick.at < 350) return;
      armKick('', kick);
      toast(`${name} foi removido da sala. Dá para voltar com o código.`);
      return room?.host?.kick(id);
    }
    armKick(id, kick);
  });
  return kick;
}
// 4 s to confirm. With keyboard focus on the armed × the time only restarts (no new announcement, no render).
function waitKick(id) {
  clearTimeout(armedTimer);
  if (!id) return;
  armedTimer = setTimeout(() => (document.querySelector('.kick.armed:focus-visible') ? waitKick(id) : armKick('')), 4000);
}
// `from`: the × that had focus; the rebuild drops it, so it goes back to the same × in the same list.
function armKick(id, from = document.activeElement?.closest?.('.kick')) {
  const back = from && { id: from.dataset.id, list: from.closest('ul')?.id };
  armedKick = { id, at: Date.now() };
  announce(id ? 'Remover? Clique de novo para confirmar' : '');
  waitKick(id);
  if (room) renderMembers(room, room.last?.members ?? []);
  if (back) document.querySelector(`#${back.list} .kick[data-id="${CSS.escape(back.id)}"]`)?.focus();
}

// quality: the screen's preset by default; the camera passes Telao.CAMERA (fixed bitrate, video only).
async function applyBitrate(pc, quality = currentQuality) {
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
    params.encodings[0].maxBitrate = quality.kbps * 1000; // per friend; mesh, so upload = kbps × friends
    // Auto: trade resolution and fps evenly (screen capture otherwise keeps resolution and drops fps).
    // Fixed presets set none: 'maintain-framerate' pinned viewers at 480x270 in the smoke test.
    if (quality.auto) params.degradationPreference = 'balanced';
    else delete params.degradationPreference;
    await sender.setParameters(params).catch((err) => console.warn('maxBitrate not applied', err));
  }
}

function tuneSender(call, quality) {
  const pc = call.peerConnection;
  pc.addEventListener('connectionstatechange', () => applyBitrate(pc, quality));
}

// Stop sharing; we stay in the room (and keep watching others).
function stopBroadcast() {
  disarmLeave();
  const stream = broadcaster?.stream;
  broadcaster?.stop();
  releaseSources(stream); // mic and raw capture behind the mix
  broadcaster = null;
  switching = false;
  $('preview').srcObject = null;
  // Its close handler stops the stats timer; while watching it stays open for the Conexão section.
  if (!room?.watching) perfPop.close(false);
  disarmStop();
  setLiveError('');
  queue.tip = false;
  syncNotices();
  diagPrev = { call: null, stats: new Map() };
  renderViewers([]);
  $('live').hidden = true;
  announceShare();
  if (room && !$('picker').hidden) show('room');
  renderRoom();
}

// Hiding our own preview saves decoding and drawing it; what friends receive is unchanged.
// A whole screen shared from the monitor the Telão is on shows itself inside itself ("tunnel"); we cannot
// tell which monitor that is, so with no saved choice a shared whole screen hides it while we watch nobody.
function applyPreview() {
  const saved = pref.get('preview', ''); // '' (never chose) | 'on' | 'off'
  const auto = saved === '' && Boolean(broadcaster?.screen) && !room?.watching;
  const off = saved === 'off' || auto;
  const want = off ? null : (broadcaster?.stream ?? null);
  $('preview').hidden = off;
  if ($('preview').srcObject !== want) $('preview').srcObject = want;
  // One line on the stage (the on-air pill already says "no ar"); the corner thumbnail shows only the button.
  $('self-state').textContent = auto ? 'A prévia fica escondida aqui para não aparecer duas vezes na sua tela.' : 'A prévia está oculta.';
  setLabel($('preview-toggle'), off ? 'Mostrar prévia' : 'Ocultar prévia');
  setIcon($('preview-toggle'), off ? 'i-eye' : 'i-eye-off');
  $('preview-toggle').title = off ? 'Mostrar a prévia' : 'Ocultar a prévia (a galera continua vendo)';
  $('preview-toggle').setAttribute('aria-pressed', String(off));
  $('self').classList.toggle('off', off);
}
$('preview-toggle').addEventListener('click', () => {
  pref.set('preview', $('preview').hidden ? 'on' : 'off');
  applyPreview();
});

// Diagnostics: one plain line (quality, size, GPU or CPU); the technical lines are copied on request.
const LIMITED_BY = { cpu: 'processador', bandwidth: 'internet', other: 'outro motivo' };
const SIMPLE_LIMIT = { none: 'Boa', cpu: 'Processador no limite', bandwidth: 'Internet limitando' };
const IDLE_FPS = 10; // under this with nothing limiting the encoder, the screen is simply not changing
let diagTimer;
let diagDetails = '';
let diagPrev = { call: null, stats: new Map() };
async function updateDiag() {
  const call = broadcaster && [...broadcaster.calls.values()][0];
  const out = $('diag-out');
  if (!call?.peerConnection) {
    diagDetails = '';
    $('diag-copy').disabled = true;
    return (out.textContent = 'Como está a transmissão aparece quando alguém estiver assistindo.');
  }
  if (diagPrev.call !== call) diagPrev = { call, stats: new Map() };
  const report = await call.peerConnection.getStats();
  const lines = [];
  let plain = '';
  report.forEach((s) => {
    if (s.type !== 'outbound-rtp') return;
    const codec = report.get(s.codecId);
    const prev = diagPrev.stats.get(s.id);
    diagPrev.stats.set(s.id, s);
    const kbps = prev ? Math.round(((s.bytesSent - prev.bytesSent) * 8) / (s.timestamp - prev.timestamp)) : '…'; // bits per ms = kbps
    const name = codec?.mimeType?.split('/')[1] ?? '?';
    if (s.kind === 'video') {
      const reason = s.qualityLimitationReason;
      // WebRTC sends few frames when nothing moves; that is not a quality problem.
      const idle = reason === 'none' && s.framesPerSecond != null && s.framesPerSecond < IDLE_FPS;
      const quality = idle ? 'Poucos quadros (normal se a tela estiver parada)' : (SIMPLE_LIMIT[reason] ?? 'Qualidade reduzida');
      // Only when a lighter preset exists (720p30 and 480p30 are already the light ones).
      const heavy = currentQuality.height > 720 || currentQuality.fps > 30;
      const hint = reason === 'cpu' && heavy ? (currentQuality.fps > 30 ? ' · tente 720p ou 30 fps' : ' · tente 720p') : '';
      plain = `${quality} · ${s.frameHeight ?? '?'}p · ${s.powerEfficientEncoder ? 'placa de vídeo' : 'processador'}${hint}`;
      const limit = reason && reason !== 'none' ? ` · limitado por: ${LIMITED_BY[reason] ?? reason}` : '';
      lines.push(`Vídeo: ${name} · codificado ${s.powerEfficientEncoder ? 'na placa de vídeo' : 'no processador'} (${s.encoderImplementation ?? '?'})`);
      lines.push(`  ${s.frameWidth ?? '?'}×${s.frameHeight ?? '?'} · ${Math.round(s.framesPerSecond ?? 0)} fps · ${kbps} kbps${limit}`);
    } else if (!broadcaster?.stream.silent) {
      const stereo = /stereo=1/.test(codec?.sdpFmtpLine ?? '') ? 'estéreo' : 'mono';
      lines.push(`Som: ${name} · ${stereo} · ${kbps} kbps`);
    }
  });
  diagDetails = lines.length ? `${plain}\n${lines.join('\n')}` : '';
  $('diag-copy').disabled = !diagDetails;
  out.textContent = plain || 'Conectando…';
}
const stopDiag = () => clearInterval(diagTimer);
$('perf-pop').addEventListener('open', () => {
  stopDiag();
  const tick = () => updateDiag().catch((err) => console.warn('stats failed', err));
  tick();
  diagTimer = setInterval(tick, 2000);
});
$('perf-pop').addEventListener('close', stopDiag); // no stats queries while nobody looks
$('diag-copy').addEventListener('click', () => copyText(diagDetails, $('diag-copy')));
$('link-copy').addEventListener('click', () => copyText(linkText, $('link-copy')));

const copiedTimers = new WeakMap();
// Copies text and flashes "Copiado!" (or the button's data-done) before going back to its idle words (data-idle).
async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return; // clipboard refused: the code stays selectable (user-select: all)
  }
  btn.dataset.idle ??= btn.querySelector('.label').textContent;
  setIcon(btn, 'i-check');
  setLabel(btn, btn.dataset.done || 'Copiado!');
  btn.classList.add('copied');
  clearTimeout(copiedTimers.get(btn));
  copiedTimers.set(btn, setTimeout(() => {
    setIcon(btn, 'i-copy');
    setLabel(btn, btn.dataset.idle);
    btn.classList.remove('copied');
  }, 1600));
}
const copyCode = (btn) => copyText($('room-code').textContent, btn);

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
// `message` is a string or a list of nodes/strings. live: a warning while typing, which does not mark the field or steal focus.
function fieldError(id, message, { live = false } = {}) {
  $(`${id}-error`).replaceChildren(...(message ? [message].flat() : []));
  $(id).setAttribute('aria-invalid', String(Boolean(message) && !live));
  $(id).classList.toggle('warn', Boolean(message) && live); // same red border while typing, without claiming the field is invalid yet
  if (id === 'code') syncCodeMeta();
  if (message && !live) $(id).focus();
}
$('nickname').addEventListener('input', () => fieldError('nickname', ''));
// A character the alphabet lacks is wrong whatever the length; a wrong count is not, while still typing.
// The message is only touched when its text changes: the live region would re-announce it on every key.
function checkCode() {
  const problem = Telao.describeCodeProblem($('code').value);
  const next = problem?.kind === 'chars' ? codeProblemText(problem) : '';
  const text = [next].flat().map((n) => n.textContent ?? n).join('');
  if (text !== $('code-error').textContent) fieldError('code', next, { live: true });
  else syncCodeMeta();
}
$('code').addEventListener('input', checkCode);

const lastCode = () => Telao.normalizeRoomCode(pref.get('lastCode', ''));
// Under the code: "faltam 3" inside the field while it is incomplete and has no error; the tip gives way to an error
// and, with the field empty, to a link to the last room that really opened. Screen readers only hear "completo".
function syncCodeMeta() {
  const value = $('code').value;
  const n = value.toLowerCase().replace(/[^a-z0-9]/g, '').length;
  const left = Telao.CODE_LEN - n;
  const error = Boolean($('code-error').textContent);
  $('code-count').hidden = !(n > 0 && left > 0 && !error);
  $('code-count').textContent = left === 1 ? 'falta 1' : `faltam ${left}`;
  const last = value.trim() ? null : lastCode();
  $('last-room').hidden = !last;
  if (last) $('last-room-code').textContent = pretty(last);
  const done = value.trim() && !Telao.describeCodeProblem(value) ? 'Código completo.' : '';
  if ($('code-done').textContent !== done) $('code-done').textContent = done;
  // One line under the code at most: the error replaces it, the last room or "Código completo" replaces the tip.
  $('code-help').hidden = error || Boolean(last) || Boolean(done);
  $('code-ok').hidden = error || !done;
  $('code-meta').hidden = [...$('code-meta').children].every((el) => el.hidden); // no dead space in the column
}
// Shows only the code, grouped as people see it (xxxx-xxxx-xx), when the text holds one. Returns whether it did.
function fillCode(text) {
  const code = Telao.normalizeRoomCode(text);
  if (!code) return false;
  $('code').value = pretty(code);
  checkCode();
  return true;
}
// Grouped once the field is left or something is pasted; never while typing, so the caret stays put.
$('code').addEventListener('blur', () => fillCode($('code').value));
// Nothing in the pasted text looks like a code. A valid code already in the field stays: a light warning only.
function codeNotFound() {
  const miss = 'Não achei um código no que você copiou.';
  if (Telao.normalizeRoomCode($('code').value)) fieldError('code', `${miss} Mantive o que estava no campo.`, { live: true });
  else fieldError('code', `${miss} Copie o código inteiro da conversa e tente de novo.`);
}
$('code').addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text') ?? '';
  if (fillCode(text)) return e.preventDefault(); // a message around the code: keep only the code
  // A sentence or a long text is never what the field wants; a short word without spaces may be a typed code.
  if (text.trim().split(/\s+/).length > 3 || text.replace(/[^a-z0-9]/gi, '').length > 14) {
    e.preventDefault();
    codeNotFound();
  }
});
// "Colar": reads the clipboard (text only, through the main process) and fills the code or says there is none.
$('code-paste').addEventListener('click', async () => {
  let text = '';
  try {
    text = await window.desktop.readClipboard();
  } catch (err) {
    console.warn('clipboard unavailable', err);
  }
  $('code').focus();
  if (!fillCode(text)) codeNotFound();
});
// The last room in one click once there is a nickname; without one, the nickname is what is missing.
$('last-room').addEventListener('click', () => {
  fillCode(lastCode());
  if ($('nickname').value.trim()) $('join-form').requestSubmit();
  else $('nickname').focus();
});

// Create/Join wait for the room: the pressed button says what it is doing, both stay off.
function homeBusy(pressed) {
  for (const b of [$('join-submit'), $('create-room')]) {
    setBusy(b, b === pressed ? (b === $('create-room') ? 'Criando…' : 'Entrando…') : null);
    b.disabled = Boolean(pressed);
  }
}
const badChar = (c) => Object.assign(document.createElement('code'), { className: 'bad-char', textContent: `“${c}”` }); // textContent only: it comes from what was pasted
function codeProblemText({ kind, n, bad }) {
  const tail = ' Confira com quem mandou.';
  if (kind === 'empty') return 'Cole o código que te mandaram.';
  if (kind === 'short') return (n === 1 ? 'Falta 1 caractere.' : `Faltam ${n} caracteres.`) + tail;
  if (kind === 'long') return (n === 1 ? 'Sobra 1 caractere.' : `Sobram ${n} caracteres.`) + tail;
  const list = bad.flatMap((c, i) => (i ? [i === bad.length - 1 ? ' e ' : ', ', badChar(c)] : [badChar(c)]));
  return ['O código tem ', ...list, `, que ${bad.length === 1 ? 'não existe' : 'não existem'} em códigos do Telão. Cole de novo o que te mandaram.`];
}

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
  if (!name) return;
  homeBusy($('create-room'));
  enterRoom(Telao.createRoomCode(), name, true);
}

function joinRoom(event) {
  event.preventDefault();
  const name = nickname();
  if (!name) return;
  const problem = Telao.describeCodeProblem($('code').value);
  if (problem) {
    fieldError('code', codeProblemText(problem));
    return;
  }
  const code = Telao.normalizeRoomCode($('code').value);
  homeBusy($('join-submit'));
  enterRoom(code, name, false);
}

async function enterRoom(code, name, create) {
  if (room) return;
  fieldError('nickname', '');
  fieldError('code', '');
  const r = (room = { code, name, peer: null, conn: null, host: null, last: null, watching: null, retryUntil: 0, settleUntil: 0, settleHost: null, dead: new Set(), cams: new Map(), camDead: new Set(), create, slow: false });
  setCameraError(''); // the camera always starts off in a new room
  // Still no answer after 3 s: the stage offers "Cancelar" (the home screen is already behind us).
  setTimeout(() => {
    if (room !== r || r.last) return;
    r.slow = true;
    renderRoom();
  }, 3000);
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
      r.host = new Telao.RoomHost(peer, r.code, r.peer.id, { prev, onRefused: (who) => room === r && toast(`${who || 'Alguém'} tentou entrar com outra versão do Telão.`) });
      return;
    } catch (err) {
      if (err.type !== 'unavailable-id' || Date.now() + wait > deadline || room !== r) throw err;
      await sleep(wait);
    }
  }
}

function connectRoom(r, retryMs = 0) {
  r.retryUntil = Date.now() + retryMs;
  r.hostLeft = false;
  r.conn?.close();
  const conn = r.peer.connect(Telao.peerIdFor(r.code), { metadata: { name: r.name, protocol: Telao.PROTOCOL }, reliable: true });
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
    const refused = Telao.parseRefusal(data);
    if (refused !== null) return endRoom(Telao.refusalText(refused));
    if (data?.type === 'host-left') {
      r.hostLeft = true; // on purpose: if nobody can take over, the room is over and "Entrar de novo" would be pointless
      return lost(); // the room host is leaving: start the handoff now
    }
    const kicked = Telao.parseKickNotice(data);
    if (kicked) {
      broadcaster?.kick(kicked); // a removed person loses our screen and our camera
      camera?.kick(kicked);
      return;
    }
    if (data?.type === 'camera-full') {
      stopCamera();
      return toast(CAMERA_FULL);
    }
    const snap = Telao.parseRoomMessage(data, r.code);
    if (!snap) return;
    if (!gotRoom) pref.set('lastCode', r.code); // the room really opened: offer it again on the home screen
    gotRoom = true;
    homeBusy(null);
    r.last = snap;
    r.dead.clear(); // a fresh list: screens that failed may be back (or are gone from it)
    r.camDead.clear();
    syncCameras(r);
    // New room host after a handoff: tell it again that we are sharing (and that our camera is on).
    if (broadcaster && !snap.sharers.some((s) => s.id === r.peer.id)) announceShare();
    if (camera && !snap.cameras.some((c) => c.id === r.peer.id)) announceCamera();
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
  if (r.last) endRoom('A conexão com a sala caiu.', true);
  else endRoom(Telao.errorMessage('peer-unavailable'));
}

// The room host left or dropped: the oldest member takes over, everyone else reconnects.
async function hostLost(r) {
  // Closed before the member list arrived (full room, or an older host that refused us): nobody to take over.
  if (!r.last) return endRoom('Não deu para entrar na sala: ela pode estar cheia ou ter acabado.');
  const next = Telao.nextHost(r.last);
  if (!next) {
    if (r.hostLeft) pref.set('lastCode', ''); // a room that ended for good is not worth offering again
    const who = r.last.members.find((m) => m.id === r.last.hostId)?.name;
    return endRoom(who ? `${who} encerrou a sala.` : 'A sala terminou.', !r.hostLeft); // a dropped link may come back; a goodbye will not
  }
  setStatus('Trocando de anfitrião…', true);
  // Sharers re-announce to the new host one by one: keep watching meanwhile.
  // 15 s: as long as hostRoom() keeps retrying the room id, so by then every owner has reconnected and re-announced.
  r.settleUntil = Date.now() + 15000;
  setTimeout(() => room === r && (syncCameras(r), renderRoom()), 15500); // cameras nobody re-announced go away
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
    if (r.cams.has(target)) return cameraDied(r, target);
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

// ---------- cameras (v0.7) ----------
// Ours runs its own Broadcaster on telao-<code>-cam-<random>, video only. Never remembered as on:
// every room starts with it off. Everyone else's camera is watched on its own connection, apart from the screen.
const CAMERA_FULL = 'Limite de 6 câmeras na sala';
let camera = null; // our camera's Broadcaster
let cameraBusy = false;
const setCameraError = (text) => ($('camera-error').textContent = text);
function cameraError(err) {
  console.warn('camera failed', err);
  if (err.type) return err.message; // from openPeer(): already a friendly message
  if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') return 'Nenhuma câmera encontrada. Conecte uma câmera e tente de novo.';
  if (err.name === 'NotAllowedError') return 'O Windows não liberou a câmera. Libere em Configurações > Privacidade e segurança > Câmera e tente de novo.';
  if (err.name === 'NotReadableError' || err.name === 'AbortError') return 'A câmera está em uso por outro programa. Feche esse programa e tente de novo.';
  return 'Não consegui ligar a câmera. Tente de novo.';
}
async function openCamera() {
  const { width, height, fps } = Telao.CAMERA;
  const id = $('camera-device').value;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, // the voice stays on Discord
    video: { ...(id && { deviceId: { exact: id } }), width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps } },
  });
  for (const t of stream.getVideoTracks()) t.contentHint = 'motion'; // a face moves: keep the frame rate, not the detail
  return stream;
}
async function startCamera() {
  const r = room;
  if (!r?.last || camera || cameraBusy) return;
  if (r.last.cameras.filter((c) => c.id !== r.peer.id).length >= Telao.MAX_CAMERAS) return toast(CAMERA_FULL);
  cameraBusy = true;
  setCameraError('');
  renderRoom();
  let stream;
  let peer;
  try {
    stream = await openCamera();
    peer = await openPeer(Telao.cameraPeerId(r.code, Telao.createRoomCode()));
    if (room !== r || camera) throw Object.assign(new Error('left'), { gone: true });
    keepRegistered(peer);
    camera = new Telao.Broadcaster(peer, stream, { onCall: (call) => tuneSender(call, Telao.CAMERA) });
    peer.on('error', (err) => console.warn('camera peer error', err));
    announceCamera();
    announce('Câmera ligada');
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    peer?.destroy();
    if (err.gone || room !== r) return;
    setCameraError(cameraError(err));
    if ($('camera-pop').hidden) $('camera-toggle').click(); // turned on with C: the popover shows why it failed
  } finally {
    cameraBusy = false;
    renderRoom();
  }
}
function stopCamera() {
  if (!camera) return;
  camera.stop(); // stops the camera's tracks and drops every viewer
  camera = null;
  announceCamera();
  renderRoom();
}
// The camera button in the popover and the C key. No camera to pick from: C opens the popover instead.
function toggleCamera() {
  if (camera) {
    stopCamera();
    announce('Câmera desligada');
  } else startCamera();
}
function announceCamera() {
  const conn = room?.conn;
  if (!conn?.open) return;
  try {
    conn.send(camera ? { type: 'camera', peerId: camera.peer.id } : { type: 'camera-off' });
  } catch {
    // the room host is changing; the next room list makes us announce again
  }
}
// Another camera from the list. A camera that drops is not dialed again until a newer list still has it (like r.dead).
function watchCamera(r, peerId) {
  const conn = r.peer.connect(peerId, { metadata: { name: r.name } });
  r.cams.set(peerId, { conn, call: null, stream: null });
  conn.on('close', () => r.cams.get(peerId)?.conn === conn && cameraDied(r, peerId));
}
function closeCamera(r, peerId) {
  const cam = r.cams.get(peerId);
  r.cams.delete(peerId); // first, so the close below is not taken for a dead camera
  cam?.call?.close();
  cam?.conn.close();
}
function cameraDied(r, peerId) {
  r.camDead.add(peerId);
  closeCamera(r, peerId);
  if (room !== r) return;
  syncCameras(r);
  renderRoom();
}
function syncCameras(r) {
  if (!r?.peer || !r.last) return;
  const listed = new Set(r.last.cameras.filter((c) => c.id !== r.peer.id).map((c) => c.peerId));
  // During a host change cameras come back one by one as their owners re-announce: keep them meanwhile.
  if (Date.now() > r.settleUntil) for (const peerId of [...r.cams.keys()]) if (!listed.has(peerId)) closeCamera(r, peerId);
  for (const peerId of listed) if (!r.cams.has(peerId) && !r.camDead.has(peerId)) watchCamera(r, peerId);
}
// One tile per camera; tiles are kept (not rebuilt) so their videos keep playing.
let camerasFolded = false;
function renderCameras(r, screenOn) {
  const items = camera ? [{ key: 'me', name: 'Você', stream: camera.stream, me: true }] : [];
  for (const c of r?.last?.cameras ?? []) {
    const cam = c.id !== r.peer?.id && r.cams.get(c.peerId);
    if (cam) items.push({ key: c.peerId, name: c.name, stream: cam.stream });
  }
  const box = $('camera-tiles');
  const keys = new Set(items.map((i) => i.key));
  for (const fig of [...box.children]) if (!keys.has(fig.dataset.key)) fig.remove();
  for (const { key, name, stream, me } of items) {
    let fig = [...box.children].find((f) => f.dataset.key === key);
    if (!fig) {
      fig = document.createElement('figure');
      fig.dataset.key = key;
      const video = Object.assign(document.createElement('video'), { autoplay: true, playsInline: true, muted: true });
      fig.append(video, document.createElement('figcaption'));
      box.append(fig);
    }
    fig.classList.toggle('me', Boolean(me)); // ours is mirrored and comes straight from the camera, not the network
    fig.querySelector('figcaption').textContent = name; // text only: names come from other machines
    const video = fig.querySelector('video');
    if (video.srcObject !== stream) video.srcObject = stream;
  }
  const cams = $('cameras');
  cams.hidden = !items.length;
  cams.classList.toggle('strip', screenOn);
  cams.classList.toggle('folded', screenOn && camerasFolded);
  // The grid is laid out from the count: 1, 2 side by side, 2x2 up to 4, 3x2 up to 6.
  const n = items.length;
  cams.style.setProperty('--n', n);
  cams.style.setProperty('--cols', n <= 1 ? 1 : n <= 4 ? 2 : 3);
  cams.style.setProperty('--rows', n <= 2 ? 1 : 2);
  const fold = $('cameras-fold');
  fold.setAttribute('aria-expanded', String(!camerasFolded));
  fold.title = camerasFolded ? 'Mostrar as câmeras' : 'Esconder as câmeras';
  setLabel(fold, `Câmeras (${n})`);
  setIcon(fold, camerasFolded ? 'i-video' : 'i-eye-off');
  const on = Boolean(camera);
  $('camera-toggle').setAttribute('aria-label', on ? 'Câmera (ligada)' : 'Câmera (desligada)');
  $('camera-toggle').title = on ? 'Câmera ligada: desligar ou trocar (C)' : 'Câmera desligada: ligar ou escolher qual (C)';
  setIcon($('camera-toggle'), on ? 'i-video' : 'i-video-off');
  setIcon($('camera-switch'), on ? 'i-video-off' : 'i-video');
  setLabel($('camera-switch'), cameraBusy ? 'Ligando…' : on ? 'Desligar câmera' : 'Ligar câmera');
  $('camera-switch').setAttribute('aria-disabled', String(cameraBusy || !r?.last)); // not `disabled`: the focus stays on it
  return items.length > 0 && !screenOn; // the grid covers the stage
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
  stopLinkStats(w);
  w.call?.close();
  w.conn.close();
  $('remote').srcObject = null;
}

// What the viewer receives, from getStats() every 2 s while a screen plays; stops with the watch (no stray timer).
let linkText = '';
function showLink(line, text) {
  linkText = text;
  $('link-out').textContent = line;
  $('link-copy').disabled = !text;
}
function stopLinkStats(w) {
  clearInterval(w.linkTimer);
  w.linkTimer = null;
  showLink('Medindo…', '');
}
function startLinkStats(r, call) {
  const w = r.watching;
  const hist = { all: [], first: null };
  let busy = false;
  let lastFreezes = null;
  clearInterval(w.linkTimer);
  w.linkTimer = setInterval(async () => {
    if (busy || r.watching?.call !== call) return;
    busy = true;
    try {
      const sample = Telao.linkSample(await call.peerConnection.getStats());
      if (r.watching?.call !== call || !sample.t) return; // no video report yet
      Telao.pushLinkSample(hist, sample);
      const sum = Telao.summarizeLink(hist);
      if (!sum) return;
      const report = Telao.linkReport(sum);
      showLink([sum.line, ...sum.reasons].join('\n'), report);
      const freezes = sum.freezesSession;
      if (lastFreezes != null && freezes > lastFreezes) console.warn('[telao] video froze', report);
      lastFreezes = freezes;
    } catch (err) {
      console.warn('link stats failed', err);
    } finally {
      busy = false;
    }
  }, 2000);
}

function answerCall(r, call) {
  const cam = room === r && r.cams.get(call.peer);
  if (cam) {
    if (cam.call !== call) cam.call?.close();
    cam.call = call;
    call.answer(undefined, { sdpTransform: Telao.tuneSdp }); // receive-only
    Telao.watchConnection(call.peerConnection, () => r.cams.get(call.peer)?.call === call && cameraDied(r, call.peer), 5000);
    call.on('stream', (stream) => {
      if (r.cams.get(call.peer)?.call !== call) return;
      cam.stream = stream;
      renderRoom();
    });
    return;
  }
  // Only the screen we chose may call us (an old 0.5 broadcast on the room id would, too).
  if (room !== r || call.peer !== r.watching?.peerId) return call.close();
  r.watching.call = call;
  call.answer(undefined, { sdpTransform: Telao.tuneSdp }); // receive-only; ask for stereo sound
  // The sharer's app died: PeerJS may never say so. (peerConnection exists only after answer().)
  Telao.watchConnection(call.peerConnection, () => r.watching?.call === call && (r.dead.add(call.peer), stopWatching(r), renderRoom()), 5000);
  call.on('stream', (stream) => {
    if (r.watching?.call !== call) return;
    for (const rec of call.peerConnection.getReceivers()) {
      // A small cushion (video and audio alike, to keep lip-sync): at 0 every network wobble shows as a stall.
      if ('jitterBufferTarget' in rec) rec.jitterBufferTarget = Telao.JITTER_BUFFER_MS;
    }
    if (!r.watching.linkTimer) startLinkStats(r, call); // the stream event fires once per track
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
  if (listed && snap.hostId !== r.settleHost && r.settleUntil) {
    r.settleUntil = 0; // the new host lists it again
    syncCameras(r); // so cameras nobody re-announced go away now, not 15 s later
  }
  if (r?.watching && snap && Date.now() > r.settleUntil && !listed) stopWatching(r);
  const next = others.find((s) => !r.dead.has(s.peerId));
  if (r?.peer && !r.watching && next) watchSharer(r, next.peerId);

  const watched = others.find((s) => s.peerId === r?.watching?.peerId);
  $('sharer-list').replaceChildren(
    ...sharers.map((s, i) => {
      const li = document.createElement('li');
      if (s.id === me) {
        // Alone on the stage the on-air pill already says it: no label of our own. With others, ours stays.
        if (sharers.length === 1) return null;
        // Ours is a plain label, not a toggle: there is nothing to switch to.
        const you = document.createElement('span');
        you.className = 'chip me';
        you.textContent = chipText(s, me);
        you.title = 'Sua tela';
        li.append(you);
        return li;
      }
      const btn = document.createElement('button');
      btn.className = 'chip';
      btn.dataset.peer = s.peerId;
      btn.append(chipText(s, me)); // a text node, never innerHTML: names come from other machines
      if (i < 9) {
        const key = document.createElement('span');
        key.className = 'chip-key'; // the shortcut, quietly at the end
        key.textContent = String(i + 1);
        key.setAttribute('aria-hidden', 'true');
        btn.append(key);
        btn.setAttribute('aria-keyshortcuts', String(i + 1));
      }
      btn.title = i < 9 ? `Ver a tela de ${s.name} (${i + 1})` : `Ver a tela de ${s.name}`;
      btn.setAttribute('aria-pressed', String(s === watched));
      btn.addEventListener('click', () => {
        if (room !== r || r.watching?.peerId === s.peerId) return;
        watchSharer(r, s.peerId);
        renderRoom();
      });
      li.append(btn);
      return li;
    }).filter(Boolean),
  );
  const mine = Boolean(broadcaster);
  // The performance popover shows only what there is to measure: what we receive, what we send, or a short note.
  $('perf-link').hidden = !r?.watching;
  $('diag').hidden = !broadcaster;
  $('perf-empty').hidden = Boolean(r?.watching || broadcaster);
  $('share-start').hidden = !snap || mine;
  // The big orange button only while the stage is empty; with a screen on, it is a quiet action.
  $('share-start').classList.toggle('primary', sharers.length === 0);
  $('share-start').classList.toggle('secondary', sharers.length > 0);
  $('my-live').hidden = !mine;
  $('self').hidden = !mine;
  $('self').classList.toggle('pip', Boolean(watched)); // watching a friend too: our screen shrinks to a corner

  const playing = Boolean($('remote').srcObject);
  const grid = renderCameras(r, playing || Boolean(watched) || mine);
  $('stage-empty').hidden = playing || !r || (mine && !watched) || grid;
  // Alone in the room, nobody sharing: the stage helps the room host invite people.
  const alone = Boolean(snap) && !watched && sharers.length === 0 && snap.members.length <= 1;
  $('stage-invite').hidden = !alone;
  if (alone && !grid) $('share-start').hidden = true; // the invite carries its own "Compartilhar minha tela": one orange button
  $('stage-empty-text').hidden = alone || (Boolean(r) && !snap); // still connecting: the status line says so
  $('stage-wait').hidden = !(r && !snap && r.slow);
  $('stage-wait-text').textContent = r?.create ? 'Criando a sala…' : 'Procurando a sala…';
  if (mine) applyPreview(); // watching a friend again (or not) changes the default
  $('invite-code').textContent = $('room-code').textContent;
  $('invite-pop-code').textContent = $('room-code').textContent;
  $('stage-empty-text').textContent = watched ? `Conectando à tela de ${watched.name}…` : 'Ninguém está compartilhando. Clique em "Compartilhar minha tela".';
  if (r?.conn?.open && snap) setStatus(playing && watched ? `Assistindo ${watched.name}` : 'Na sala');
  renderMembers(r, snap?.members ?? []);
  $('room').classList.toggle('connecting', Boolean(r) && !snap);
  const theater = Boolean(r) && playing && Boolean(watched);
  // Watching a friend: the video takes the whole window, bars float over it, and the people panel starts folded (P opens it).
  if (theater !== autoHide.allowed) toggleAudience(theater ? false : pref.get('audience', '1') === '1', false);
  autoHide.allowed = theater;
  $('room').classList.toggle('theater', theater);
  if (theater && !broadcaster) firstTip('viewer');
  wake();
}

// Who is in the room; the room host can remove people.
function renderMembers(r, members) {
  // Alone, "Na sala (1)" is just the icon: the number only matters once someone else is here.
  const alone = members.length <= 1;
  setLabel($('audience-toggle'), alone ? 'Na sala' : `Na sala (${members.length})`);
  $('audience-toggle').classList.toggle('solo', alone);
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
      if (sharing.has(id)) {
        const live = document.createElement('span');
        live.className = 'live-tag'; // the red dot alone would leave the meaning to the colour
        live.textContent = ' · ao vivo';
        label.append(live);
      }
      if (amHost && id !== me) li.append(kickButton(member));
      return li;
    }),
  );
}

// save=false: the app folded or restored it by itself (theater), so the person's own choice stays.
function toggleAudience(open = $('audience-panel').hidden, save = true) {
  $('audience-panel').hidden = !open;
  $('audience-toggle').setAttribute('aria-expanded', String(open));
  if (save) pref.set('audience', open ? '1' : '');
}

// Leaves everything; the room view stays with the message so people see why it ended.
// rejoin: the reason was not our removal, so "Entrar de novo" is offered.
let ended = { code: '', name: '' };
function endRoom(message = '', rejoin = false) {
  const r = room;
  if (!r) return;
  homeBusy(null);
  disarmLeave();
  if (broadcaster) stopBroadcast(); // while room is set, so the unshare still goes out
  stopCamera();
  setCameraError('');
  for (const peerId of [...r.cams.keys()]) closeCamera(r, peerId);
  room = null;
  setLiveError('');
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
  ended = { code: r.code, name: r.name };
  $('room-ended-retry').hidden = !rejoin;
  setStatus(message);
  renderRoom();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (message && !$('room').hidden) $('room-ended-back').focus();
}

function leaveRoom() {
  disarmLeave();
  endRoom();
  show('home');
}

function toggleFullscreen() {
  if (!document.fullscreenElement) $('stage').requestFullscreen().catch(() => {});
  else document.exitFullscreen().catch(() => {});
}

function applyVolume() {
  const remote = $('remote');
  const level = Number($('volume').value);
  remote.volume = level / 100;
  const silent = remote.muted || level === 0;
  setLabel($('mute'), remote.muted ? 'Ativar som' : 'Mudo');
  $('mute').title = remote.muted ? 'Ativar som (M)' : 'Mudo (M)';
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
$('share-start').addEventListener('click', () => openPicker());
$('picker-refresh').addEventListener('click', () => openPicker(true));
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
$('audience-toggle').addEventListener('click', () => toggleAudience(undefined, !autoHide.allowed));
const disarmStop = confirmTwice($('stop'), () => `Parar para ${viewerNames.length} ${viewerNames.length === 1 ? 'pessoa' : 'pessoas'}?`, stopBroadcast, () => viewerNames.length > 0);
const disarmLeave = confirmTwice($('leave'), 'Sair e parar a transmissão?', leaveRoom, () => Boolean(broadcaster) && viewerNames.length > 0);
// In a narrow window the bar buttons keep a short word (never just the icon): "Parar", "Trocar".
const compact = matchMedia('(max-width: 900px)');
function shortLabels() {
  for (const [id, short] of [['stop', 'Parar'], ['switch-source', 'Trocar']]) {
    const b = $(id);
    b.dataset.long ??= b.querySelector('.label').textContent;
    b.dataset.label = compact.matches ? short : b.dataset.long;
    if (!b.classList.contains('confirming')) setLabel(b, b.dataset.label);
  }
}
compact.addEventListener('change', shortLabels);
shortLabels();
$('invite-pop-copy').addEventListener('click', () => copyCode($('invite-pop-copy')));
$('invite-copy').addEventListener('click', () => copyCode($('invite-copy')));
$('invite-share').addEventListener('click', () => openPicker());
$('join-form').addEventListener('submit', joinRoom);
$('fullscreen').addEventListener('click', toggleFullscreen);
$('remote').addEventListener('dblclick', () => $('remote').srcObject && toggleFullscreen());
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
$('camera-switch').addEventListener('click', () => $('camera-switch').getAttribute('aria-disabled') !== 'true' && toggleCamera());
// The strip over a screen can be folded to a small "Câmeras (N)"; for this session only.
$('cameras-fold').addEventListener('click', () => {
  camerasFolded = !camerasFolded;
  renderRoom();
});
// The chosen camera is remembered (like the microphone); being on is not. Switching while on keeps every viewer.
$('camera-device').addEventListener('change', async () => {
  pref.set('camera', $('camera-device').value);
  const b = camera;
  if (!b || cameraBusy) return;
  cameraBusy = true;
  renderRoom();
  try {
    const stream = await openCamera();
    if (camera !== b) stream.getTracks().forEach((t) => t.stop());
    else await b.replaceStream(stream);
    setCameraError('');
  } catch (err) {
    setCameraError(cameraError(err));
  } finally {
    cameraBusy = false;
    renderRoom();
  }
});
$('room-ended-back').addEventListener('click', leaveRoom);
$('room-ended-retry').addEventListener('click', () => {
  leaveRoom();
  $('nickname').value ||= ended.name;
  $('code').value = pretty(ended.code);
  $('join-form').requestSubmit();
});
$('join-cancel').addEventListener('click', () => {
  const create = Boolean(room?.create);
  leaveRoom();
  $(create ? 'create-room' : 'code').focus();
});
popover($('sound-toggle'), $('sound-pop'), () => $('volume'));
popover($('camera-toggle'), $('camera-pop'), () => $('camera-switch'));
const perfPop = popover($('perf-toggle'), $('perf-pop'), () => $('perf-pop'));
popover($('invite-open'), $('invite-pop'), () => $('invite-pop-copy'));
// The shortcut sheet: "?" or the "Atalhos" item of the on-air popover; Esc, "?" or a click outside close it.
const keysSheet = popover($('keys-open'), $('keys-sheet'), () => $('keys-sheet'), { returnFocus: true });
popover($('on-air'), $('live-pop'), () => $('live-pop'));
const audioPop = popover($('audio-toggle'), $('audio-pop'), () => document.querySelector('input[name="audio"]:checked'));
const qualityPop = popover($('quality-toggle'), $('quality-pop'), () => $('quality'));
// A short window opens the options in a column on the left: the cards make room instead of sitting under it.
for (const type of ['open', 'close']) for (const pop of ['audio-pop', 'quality-pop']) $(pop).addEventListener(type, () => $('picker').classList.toggle('options-open', audioPop.isOpen || qualityPop.isOpen));
// The cards stop above the footer, whatever height it has (it wraps in a narrow window).
new ResizeObserver(() => $('picker').style.setProperty('--footer-h', `${$('picker-actions').offsetHeight}px`)).observe($('picker-actions'));
// The camera column starts under the open "Na sala" panel (same corner), plus an 8px gap.
new ResizeObserver(() => {
  const h = $('audience-panel').offsetHeight;
  $('stage').style.setProperty('--panel-h', `${h ? h + 8 : 0}px`);
}).observe($('audience-panel'));

// Like a video player: while we watch a friend's screen, the bars fade after 2.5 s without
// the mouse moving. They stay while the mouse or keyboard focus is on them, the mouse is on any
// button (its tooltip would outlive the bars) or a popover is open.
const autoHide = { allowed: false, timer: 0 };
function wake() {
  $('room').classList.remove('idle');
  clearTimeout(autoHide.timer);
  if (!autoHide.allowed) return;
  autoHide.timer = setTimeout(() => {
    const busy = document.querySelector('.popover:not([hidden])') || document.querySelector('#room > .bar:hover, #room > .sharers:hover, #room > .bar:has(:focus-visible), #room > .sharers:has(:focus-visible), #cameras-fold:focus-visible, #room :is(button, a):hover');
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
// Room shortcuts, ignored while typing or choosing in a field: F fullscreen, M mute, 1-9 the Nth screen,
// S share or switch, Shift+S stop, P the room panel, C the camera, ? the list of shortcuts.
document.addEventListener('keydown', (e) => {
  if ($('room').hidden || $('room').classList.contains('ended') || e.repeat || e.ctrlKey || e.altKey || e.metaKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if (key === 'f') toggleFullscreen();
  else if (key === 's') {
    if (e.shiftKey) broadcaster && $('stop').click(); // same two-step confirmation as the button
    else if (broadcaster) $('switch-source').click();
    else if (room?.last) $(!$('share-start').hidden ? 'share-start' : 'invite-share').click();
  } else if (e.key === '?') keysSheet.isOpen ? keysSheet.close(true) : $('keys-open').click();
  else if (key === 'c') {
    if (!room?.last) return;
    if (camera || $('camera-device').options.length > 1) toggleCamera();
    else if ($('camera-pop').hidden) $('camera-toggle').click(); // no camera found: the popover says why and lets them try
  } else if (key === 'p') $('room').classList.contains('connecting') || toggleAudience(undefined, !autoHide.allowed);
  else if (key === 'm') {
    $('remote').muted = !$('remote').muted;
    applyVolume();
  } else if (/^[1-9]$/.test(key)) $('sharer-list').querySelectorAll('.chip')[Number(key) - 1]?.click(); // our own label ignores clicks
});
// Enter on a card shares only if that card is the selected one; any other card just gets selected by the native click.
const shouldShareOnEnter = (el) => el.classList?.contains('source') && el.getAttribute('aria-pressed') === 'true';
// Esc also disarms a pending two-step confirmation (Sair, ×).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('room').hidden && !$('stage-wait').hidden) $('join-cancel').click(); // still looking for the room: Esc is "Cancelar"
  disarmLeave();
  disarmStop();
  if (armedKick.id) armKick('');
});
// Picker shortcuts: Esc goes back (unless it only closed a popover), Enter shares the selected card.
document.addEventListener('keydown', (e) => {
  if ($('picker').hidden || e.defaultPrevented || starting) return;
  if (e.key === 'Escape') $('picker-back').click();
  else if (e.key === 'Enter' && picked && !conflict() && (e.target === document.body || shouldShareOnEnter(e.target))) {
    e.preventDefault(); // on a focused card it would also "click" it
    pickSource(picked);
  }
});
$('use-system-sound').addEventListener('click', () => {
  const radio = document.querySelector('input[name="audio"][value="system"]');
  radio.checked = true;
  radio.dispatchEvent(new Event('change'));
  $('share-confirm').focus(); // the button that held focus just vanished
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
const savedAudio = pref.get('audio', 'system'); // first time: the PC sound, what most people want to share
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
syncCodeMeta();
($('nickname').value ? $('code') : $('nickname')).focus();
toggleAudience(pref.get('audience', '1') === '1');
$('volume').value = pref.get('volume', '100');
$('remote').muted = pref.get('muted', '') === '1';
applyVolume();
refreshDevices();
