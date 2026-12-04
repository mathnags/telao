// Logic shared by the renderer (loaded as a plain <script>) and the Node tests.
(function (root) {
  const PREFIX = 'telao-';
  // 32 chars, no i/o/0/1, so `byte & 31` has no modulo bias and codes are easy to read aloud.
  const ALPHABET = 'abcdefghjklmnpqrstuvwxyz23456789';
  const CODE_LEN = 10; // 50 bits: unguessable for a code shared among friends

  function createRoomCode(randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))) {
    return Array.from(randomBytes(CODE_LEN), (b) => ALPHABET[b & 31]).join('');
  }

  // Finds a code inside a bigger text ("Entra aí: k7mq-2xpa-9d", "Telão-k7mq2xpa9d", a copied peer id):
  // alphabet characters only, standing alone, dashes (never spaces) between the groups, optionally behind "telao"/"telão".
  // Several candidates: after "telao", then xxxx-xxxx-xx, then one with a digit that is not a plain hex hash.
  // A bare 10 letters in a sentence ("aguardavam", a URL tail) only counts when it is the whole text.
  // Returns the 10 characters, or null. Codes typed with spaces are normalizeRoomCode's job.
  const CODE_IN_TEXT = new RegExp(`(?<![\\p{L}\\p{N}])(tel[aã]o[-\\s]*)?([${ALPHABET}]{4})(-?)([${ALPHABET}]{4})(-?)([${ALPHABET}]{2})(?![\\p{L}\\p{N}])`, 'gu');
  function extractRoomCode(text) {
    const whole = String(text || '').trim().toLowerCase();
    const found = [...whole.matchAll(CODE_IN_TEXT)].map((m) => {
      const code = m[2] + m[4] + m[6];
      return { code, whole: m[0] === whole, prefixed: Boolean(m[1]), dashed: Boolean(m[3] && m[5]), digit: /\d/.test(code) && !/^[\da-f]+$/.test(code) };
    });
    const pick = found.find((c) => c.prefixed) ?? found.find((c) => c.dashed) ?? found.find((c) => c.digit) ?? found.find((c) => c.whole);
    return pick ? pick.code : null;
  }

  // Accepts what friends actually paste: spaces, caps, dashes, the full peer id, or a message around the code.
  function normalizeRoomCode(input) {
    const found = extractRoomCode(input);
    if (found) return found;
    let code = String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (code.length >= 5 + 9 && code.startsWith('telao')) code = code.slice(5);
    if (code.length !== CODE_LEN || [...code].some((c) => !ALPHABET.includes(c))) return null;
    return code;
  }

  // Why a pasted code is rejected, using the same normalization as normalizeRoomCode:
  // null when it is fine, else { kind: 'empty' | 'short' | 'long', n: how many characters are missing/extra }
  // or { kind: 'chars', bad: characters the alphabet lacks, once each, in order of appearance }.
  // Bad characters win over length: fixing the length would not help.
  function describeCodeProblem(input) {
    if (extractRoomCode(input)) return null;
    let code = String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (code.length >= 5 + 9 && code.startsWith('telao')) code = code.slice(5);
    if (!code) return { kind: 'empty', n: CODE_LEN };
    const bad = [...new Set([...code].filter((c) => !ALPHABET.includes(c)))];
    if (bad.length) return { kind: 'chars', bad };
    if (code.length < CODE_LEN) return { kind: 'short', n: CODE_LEN - code.length };
    if (code.length > CODE_LEN) return { kind: 'long', n: code.length - CODE_LEN };
    return null;
  }

  const peerIdFor = (code) => PREFIX + code;

  const NAME_MAX = 24;
  // Nicknames come from other people's machines: plain text only, bounded, never empty.
  function sanitizeName(raw) {
    const clean = String(raw ?? '')
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    return [...clean].slice(0, NAME_MAX).join('').trim() || 'Anônimo';
  }

  // Host picks one; bitrate is per viewer (mesh), so upload ≈ kbps × viewers.
  // auto: capture up to 1080p30 and let WebRTC balance resolution vs fps. 30, not 60: capturing
  // 1080p60 next to a game maxed the sharer's CPU and froze viewers (founder, 2026-11-29).
  const QUALITY = {
    auto: { label: 'Automático (ajusta à internet)', width: 1920, height: 1080, fps: 30, kbps: 5000, auto: true },
    '1080p60': { label: '1920×1080 · 60 fps', width: 1920, height: 1080, fps: 60, kbps: 8000 },
    '1080p30': { label: '1920×1080 · 30 fps', width: 1920, height: 1080, fps: 30, kbps: 5000 },
    '720p60': { label: '1280×720 · 60 fps', width: 1280, height: 720, fps: 60, kbps: 5000 },
    '720p30': { label: '1280×720 · 30 fps', width: 1280, height: 720, fps: 30, kbps: 2500 },
    '480p30': { label: '854×480 · 30 fps (internet fraca)', width: 854, height: 480, fps: 30, kbps: 1200 },
  };
  const DEFAULT_QUALITY = 'auto';

  const MAX_LISTED = 50;
  // Viewer side: the host's viewer list arrives over the data channel; accept only the expected shape.
  const isKickedMessage = (data) => Boolean(data) && data.type === 'kicked';

  function parseViewersMessage(data) {
    if (!data || data.type !== 'viewers' || !Array.isArray(data.names)) return null;
    return data.names.slice(0, MAX_LISTED).map(sanitizeName);
  }
  // WebRTC's defaults suit voice: Opus in mono at ~32 kbps muffles game sound. Ask for stereo at
  // 128 kbps, and list H.264 first so Windows can encode on the GPU (VP8/VP9 run on the CPU).
  const AUDIO_BPS = 128000;
  function tuneSdp(sdp) {
    const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
    const lines = sdp.split(eol);
    const payloads = (re) => new Set(lines.map((l) => l.match(re)?.[1]).filter(Boolean));
    const opus = payloads(/^a=rtpmap:(\d+) opus\//i);
    const h264 = payloads(/^a=rtpmap:(\d+) H264\//i);
    // Among H.264 variants: packetization-mode=1 first, Chromium's order otherwise. Do not favour 42e01f:
    // favouring it made Chromium pick OpenH264 (CPU) over the GPU encoder (v0.6.5, measured on NVIDIA).
    // Searching the whole SDP is safe: with BUNDLE, payload numbers are unique in the session.
    const rank = (pt) => (/packetization-mode=1/.test(lines.find((l) => l.startsWith(`a=fmtp:${pt} `)) ?? '') ? 0 : 1);
    return lines
      .map((l) => {
        const fmtp = l.match(/^a=fmtp:(\d+) (.*)$/);
        if (fmtp && opus.has(fmtp[1])) {
          const keep = fmtp[2].split(';').filter((p) => !/^\s*(stereo|sprop-stereo|maxaveragebitrate)=/.test(p));
          return `a=fmtp:${fmtp[1]} ${[...keep, 'stereo=1', 'sprop-stereo=1', `maxaveragebitrate=${AUDIO_BPS}`].join(';')}`;
        }
        const video = l.match(/^(m=video \S+ \S+) (.*)$/);
        if (video && h264.size) {
          const list = video[2].split(' ');
          return `${video[1]} ${[...list.filter((p) => h264.has(p)).sort((a, b) => rank(a) - rank(b)), ...list.filter((p) => !h264.has(p))].join(' ')}`;
        }
        return l;
      })
      .join(eol);
  }

  const qualityFor = (key) => (Object.hasOwn(QUALITY, key) ? QUALITY[key] : QUALITY[DEFAULT_QUALITY]);

  // PeerJS's close events often never fire when the other app dies: watch the connection itself.
  // onDead may run more than once (callers guard); a short 'disconnected' blip is forgiven.
  function watchConnection(pc, onDead, graceMs) {
    let grace;
    pc?.addEventListener('connectionstatechange', () => {
      clearTimeout(grace);
      if (['failed', 'closed'].includes(pc.connectionState)) onDead();
      else if (pc.connectionState === 'disconnected') grace = setTimeout(onDead, graceMs);
    });
  }

  // ---------- room (v0.6): a directory of who is in and who shares ----------
  // The room's host runs RoomHost on telao-<code>. Every member (the host too) connects to it.
  // Each sharer runs its own Broadcaster on telao-<code>-<10 chars>; viewers watch it directly.
  const sharerPeerId = (code, suffix) => `${PREFIX}${code}-${suffix}`;
  const isSharerPeerId = (code, id) =>
    typeof id === 'string' && id.length === PREFIX.length + CODE_LEN * 2 + 1 && id.startsWith(`${PREFIX}${code}-`) && normalizeRoomCode(id.slice(-CODE_LEN)) === id.slice(-CODE_LEN);
  // Cameras (v0.7) get their own peer: telao-<code>-cam-<10 chars>, never mistaken for a screen id (other length).
  const cameraPeerId = (code, suffix) => `${PREFIX}${code}-cam-${suffix}`;
  const isCameraPeerId = (code, id) =>
    typeof id === 'string' && id.length === PREFIX.length + CODE_LEN * 2 + 5 && id.startsWith(`${PREFIX}${code}-cam-`) && normalizeRoomCode(id.slice(-CODE_LEN)) === id.slice(-CODE_LEN);
  const MAX_CAMERAS = 6;
  // 360p at 24 fps, video only (the voice stays on Discord), bitrate fixed per viewer.
  const CAMERA = { width: 640, height: 360, fps: 24, kbps: 500 };
  const ID_MAX = 64;
  const isId = (id) => typeof id === 'string' && id.length > 0 && id.length <= ID_MAX;
  const LABEL_MAX = 60;

  // Only goes up when the messages between apps change in an incompatible way (not on every app version).
  // A joiner sends it in the connect metadata; a missing field means 1, so 0.6.5 and older still get in.
  // 2: cameras (v0.7). Older apps know nothing of them, so they are refused on the way in.
  const PROTOCOL = 2;
  const protocolOf = (metadata) => (metadata?.protocol === undefined ? 1 : Number(metadata.protocol));
  const refusalMessage = () => ({ type: 'refused', protocol: PROTOCOL });
  // Joiner side: the host's protocol from a refusal, or null when the message is something else.
  const parseRefusal = (data) => (data?.type === 'refused' ? Number(data.protocol) : null);
  function refusalText(hostProtocol) {
    if (hostProtocol > PROTOCOL) return 'O seu Telão está desatualizado. Abra o app de novo e clique em Reiniciar e atualizar (ou baixe a versão nova); depois tente de novo.';
    if (hostProtocol < PROTOCOL) return 'O Telão de quem criou a sala está desatualizado. Peça para essa pessoa atualizar e tente de novo.';
    return 'O seu Telão e o de quem criou a sala estão em versões diferentes. Quem estiver desatualizado abre o app e clica em Reiniciar e atualizar; depois tente de novo.';
  }

  // Member side: only the shape we expect, names/labels cleaned, sharer ids inside this room.
  function parseRoomMessage(data, code) {
    if (!data || data.type !== 'room' || !isId(data.hostId) || !Array.isArray(data.members) || !Array.isArray(data.sharers)) return null;
    const members = data.members.filter((m) => isId(m?.id)).slice(0, MAX_LISTED).map((m) => ({ id: m.id, name: sanitizeName(m.name) }));
    const sharers = data.sharers
      .filter((s) => isId(s?.id) && isSharerPeerId(code, s.peerId))
      .slice(0, MAX_LISTED)
      .map((s) => ({ id: s.id, peerId: s.peerId, name: sanitizeName(s.name), label: cleanLabel(s.label) }));
    const cameras = (Array.isArray(data.cameras) ? data.cameras : [])
      .filter((c) => isId(c?.id) && isCameraPeerId(code, c.peerId))
      .slice(0, MAX_CAMERAS)
      .map((c) => ({ id: c.id, peerId: c.peerId, name: sanitizeName(c.name) }));
    return { hostId: data.hostId, members, sharers, cameras };
  }
  const cleanLabel = (raw) =>
    [...String(raw ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, LABEL_MAX).join('').trim();

  // Room host side: what a member may ask for.
  function parseMemberMessage(data, code) {
    if (!data || typeof data.type !== 'string') return null;
    if (data.type === 'share' && isSharerPeerId(code, data.peerId)) return { type: 'share', peerId: data.peerId, label: cleanLabel(data.label) };
    if (data.type === 'camera' && isCameraPeerId(code, data.peerId)) return { type: 'camera', peerId: data.peerId };
    if (data.type === 'unshare' || data.type === 'leave' || data.type === 'camera-off') return { type: data.type };
    return null;
  }
  // Sharers get this from the room host and cut that person's video.
  const parseKickNotice = (data) => (data?.type === 'kick' && isId(data.peerId) ? data.peerId : null);

  // Who takes over when the host leaves: the oldest member still listed. Everyone knows the
  // same list (members are in join order), so nobody has to vote.
  const nextHost = (room) => room?.members.find((m) => m.id !== room.hostId)?.id ?? null;

  class RoomHost {
    constructor(peer, code, ownerId, { onChange = () => {}, onRefused = () => {}, kickCloseDelayMs = 500, disconnectGraceMs = 5000, prev = null } = {}) {
      Object.assign(this, { peer, code, ownerId, onChange, onRefused, kickCloseDelayMs, disconnectGraceMs });
      this.members = new Map(); // id -> { name, conn, sharer: { peerId, label } | null, camera: peerId | null }, in join order
      // Which member owns which screen or camera id. A new host after a handoff starts from the last list, so
      // someone else cannot grab an id that everyone saw before its owner re-announces it.
      this.owners = new Map([...(prev?.sharers ?? []), ...(prev?.cameras ?? [])].map((s) => [s.peerId, s.id]));
      this.stopped = false;
      peer.on('connection', (conn) => this.#accept(conn));
    }

    snapshot() {
      const list = [...this.members];
      return {
        type: 'room',
        hostId: this.ownerId,
        members: list.map(([id, m]) => ({ id, name: m.name })),
        sharers: list.filter(([, m]) => m.sharer).map(([id, m]) => ({ id, name: m.name, ...m.sharer })),
        cameras: list.filter(([, m]) => m.camera).map(([id, m]) => ({ id, name: m.name, peerId: m.camera })),
      };
    }

    kick(id) {
      const m = this.members.get(id);
      if (!m || id === this.ownerId) return false;
      try {
        m.conn.send({ type: 'kicked' });
      } catch {
        // already closing: removing them is what matters
      }
      this.members.delete(id);
      setTimeout(() => m.conn.close(), this.kickCloseDelayMs);
      this.#sendAll({ type: 'kick', peerId: id }); // sharers cut their video
      this.#changed();
      return true;
    }

    #accept(conn) {
      conn.on('open', () => {
        if (this.stopped || this.members.size >= MAX_LISTED) return conn.close();
        if (protocolOf(conn.metadata) !== PROTOCOL) {
          try {
            conn.send(refusalMessage());
          } catch {
            // already closing
          }
          setTimeout(() => conn.close(), this.kickCloseDelayMs); // let the refusal reach them first
          this.onRefused(conn.metadata?.name ? sanitizeName(conn.metadata.name) : '');
          return;
        }
        this.members.get(conn.peer)?.conn.close();
        this.members.delete(conn.peer); // a rejoin goes to the end of the line
        const m = { name: sanitizeName(conn.metadata?.name), conn, sharer: null, camera: null };
        this.members.set(conn.peer, m);
        const drop = () => {
          if (this.members.get(conn.peer) !== m) return;
          this.members.delete(conn.peer);
          conn.close();
          this.#changed();
        };
        conn.on('close', drop);
        conn.on('error', drop);
        watchConnection(conn.peerConnection, drop, this.disconnectGraceMs);
        conn.on('data', (data) => {
          if (this.members.get(conn.peer) !== m) return;
          // Saying goodbye is faster and surer than waiting for PeerJS to notice the channel closed.
          if (data?.type === 'leave') return drop();
          this.#message(conn.peer, m, data);
        });
        this.#changed();
      });
    }

    #message(id, m, data) {
      const msg = parseMemberMessage(data, this.code);
      if (!msg) return;
      if (msg.type === 'share' || msg.type === 'camera') {
        if ((this.owners.get(msg.peerId) ?? id) !== id) return; // someone else's screen or camera
        if (msg.type === 'camera' && !m.camera && [...this.members.values()].filter((x) => x.camera).length >= MAX_CAMERAS) {
          try {
            m.conn.send({ type: 'camera-full' });
          } catch {
            // mid-disconnect: nothing to tell
          }
          return;
        }
        this.owners.set(msg.peerId, id);
        if (msg.type === 'share') m.sharer = { peerId: msg.peerId, label: msg.label };
        else m.camera = msg.peerId;
      } else if (msg.type === 'camera-off') m.camera = null;
      else m.sharer = null;
      this.#changed();
    }

    #sendAll(msg) {
      for (const { conn } of this.members.values()) {
        try {
          conn.send(msg);
        } catch {
          // a member that is mid-disconnect just misses this update
        }
      }
    }

    #changed() {
      const snap = this.snapshot();
      this.onChange(snap);
      this.#sendAll(snap);
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      // Clear first: each close must not send a shrinking list, or members would disagree on
      // who takes over (the successor rule runs on the last list each one got).
      const conns = [...this.members.values()].map((m) => m.conn);
      this.#sendAll({ type: 'host-left' }); // members start the handoff now, not when the close shows up
      this.members.clear();
      setTimeout(() => {
        for (const conn of conns) conn.close();
        this.peer.destroy();
      }, this.kickCloseDelayMs);
    }
  }

  // Host side: every viewer opens a data connection; the host answers by calling it with the stream.
  class Broadcaster {
    // kickCloseDelayMs: give the "you were removed" message time to reach the viewer before closing.
    // disconnectGraceMs: a viewer whose connection drops (app closed, network gone) is removed after this.
    constructor(peer, stream, { onViewers = () => {}, onCall = () => {}, kickCloseDelayMs = 500, disconnectGraceMs = 5000 } = {}) {
      this.kickCloseDelayMs = kickCloseDelayMs;
      this.disconnectGraceMs = disconnectGraceMs;
      this.peer = peer;
      this.stream = stream;
      this.onViewers = onViewers;
      this.onCall = onCall;
      this.calls = new Map();
      this.names = new Map();
      this.conns = new Map();
      // Removed from the room: never served again by this broadcast. Not a ban: rejoining the room brings a new peer id.
      this.kicked = new Set();
      this.stopped = false;
      peer.on('connection', (conn) => this.#accept(conn));
    }

    get viewers() {
      return this.calls.size;
    }

    get viewerNames() {
      return [...this.names.values()];
    }

    // [{ id, name }] for the host UI (the id is what kick() takes).
    get viewerEntries() {
      return [...this.names].map(([id, name]) => ({ id, name }));
    }

    // Host removes a viewer: tell them, cut the video now, close the channel shortly after.
    kick(peerId) {
      this.kicked.add(peerId); // even if not watching yet: the kick notice can beat their connection here
      const call = this.calls.get(peerId);
      const conn = this.conns.get(peerId);
      if (!call) return false;
      try {
        conn?.send({ type: 'kicked' });
      } catch {
        // already closing: removing them is what matters
      }
      this.calls.delete(peerId);
      this.names.delete(peerId);
      this.conns.delete(peerId);
      call.close();
      this.#changed();
      setTimeout(() => conn?.close(), this.kickCloseDelayMs);
      return true;
    }

    #accept(conn) {
      conn.on('open', () => {
        if (this.kicked.has(conn.peer)) return conn.close();
        if (this.stopped || this.calls.has(conn.peer)) return;
        const call = this.peer.call(conn.peer, this.stream, { sdpTransform: tuneSdp });
        this.calls.set(conn.peer, call);
        this.names.set(conn.peer, sanitizeName(conn.metadata?.name));
        this.conns.set(conn.peer, conn);
        this.onCall(call);
        this.#changed();
        const drop = () => {
          if (this.calls.get(conn.peer) !== call) return;
          this.calls.delete(conn.peer);
          this.names.delete(conn.peer);
          this.conns.delete(conn.peer);
          call.close();
          conn.close();
          this.#changed();
        };
        call.on('close', drop);
        call.on('error', drop);
        conn.on('close', drop);
        watchConnection(call.peerConnection, drop, this.disconnectGraceMs);
      });
    }

    // Everyone (host UI and every viewer) sees who is watching.
    #changed() {
      const names = this.viewerNames;
      this.onViewers(names, this.viewerEntries);
      for (const conn of this.conns.values()) {
        try {
          conn.send({ type: 'viewers', names });
        } catch {
          // a viewer that is mid-disconnect just misses this update
        }
      }
    }

    // Switch what is shared without dropping anyone: swap tracks on every live connection.
    // Screens always carry one video and one audio track (silent if needed), so kinds match. A kind the new
    // stream lacks (a video-only camera) goes silent on that sender rather than keep a track about to be stopped.
    async replaceStream(next) {
      const old = this.stream;
      this.stream = next; // viewers joining from now on get the new one
      const swaps = [];
      for (const call of this.calls.values()) {
        for (const sender of call.peerConnection?.getSenders() ?? []) {
          const kind = sender.track?.kind;
          if (kind) swaps.push(sender.replaceTrack(next.getTracks().find((t) => t.kind === kind) ?? null));
        }
      }
      await Promise.allSettled(swaps);
      for (const t of old.getTracks()) if (!next.getTracks().includes(t)) t.stop();
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      for (const call of this.calls.values()) call.close();
      this.calls.clear();
      this.names.clear();
      this.conns.clear();
      this.stream.getTracks().forEach((t) => t.stop());
      this.peer.destroy();
      this.onViewers([], []);
    }
  }

  const ERRORS = {
    'peer-unavailable': 'Sala não encontrada. Confira o código e se a sala ainda está aberta.',
    network: 'Sem conexão com o servidor de sinalização. Verifique a internet.',
    'server-error': 'O servidor de sinalização não respondeu. Tente de novo em instantes.',
    'unavailable-id': 'Esse código já está em uso. Tente de novo.',
    'socket-error': 'Sem conexão com o servidor de sinalização. Verifique a internet.',
    'socket-closed': 'Sem conexão com o servidor de sinalização. Verifique a internet.',
    webrtc: 'Não consegui abrir a conexão direta com o outro PC. Tente de novo.',
  };
  const errorMessage = (type) => ERRORS[type] || 'Não consegui conectar. Tente de novo em instantes.';

  // ---- viewer-side link health (from getStats of the call being watched) ----
  // Small playout cushion for the viewer: 0 turns every network wobble into a visible stall.
  const JITTER_BUFFER_MS = 120; // RTCRtpReceiver.jitterBufferTarget is in milliseconds
  const LINK_WINDOW_MS = 10000;
  const LINK_HISTORY_MS = 60000;

  // One cumulative sample from an RTCStatsReport (a Map-like with forEach/get).
  function linkSample(report) {
    const s = { t: 0, fps: null, w: null, h: null, freezes: null, freezeMs: 0, dropped: 0, lost: 0, received: 0, jitterMs: null, audioJitterMs: null, jbDelay: 0, jbCount: 0, nack: 0, pli: 0, fir: 0, rttMs: null, route: null };
    let pairId = null;
    report.forEach((x) => {
      if (x.type === 'inbound-rtp' && (x.kind || x.mediaType) === 'video') {
        s.t = x.timestamp;
        s.fps = x.framesPerSecond ?? null;
        s.w = x.frameWidth ?? null;
        s.h = x.frameHeight ?? null;
        s.freezes = x.freezeCount ?? null;
        s.freezeMs = (x.totalFreezesDuration ?? 0) * 1000;
        s.dropped = x.framesDropped ?? 0;
        s.lost = x.packetsLost ?? 0;
        s.received = x.packetsReceived ?? 0;
        s.jitterMs = x.jitter != null ? x.jitter * 1000 : null;
        s.jbDelay = x.jitterBufferDelay ?? 0;
        s.jbCount = x.jitterBufferEmittedCount ?? 0;
        s.nack = x.nackCount ?? 0;
        s.pli = x.pliCount ?? 0;
        s.fir = x.firCount ?? 0;
      } else if (x.type === 'inbound-rtp' && (x.kind || x.mediaType) === 'audio') {
        s.audioJitterMs = x.jitter != null ? x.jitter * 1000 : null;
      } else if (x.type === 'transport' && x.selectedCandidatePairId) pairId = x.selectedCandidatePairId;
    });
    let pair = pairId && report.get(pairId);
    if (!pair) report.forEach((x) => { if (x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded') pair = x; });
    if (pair) {
      s.rttMs = pair.currentRoundTripTime != null ? pair.currentRoundTripTime * 1000 : null;
      const types = [pair.localCandidateId, pair.remoteCandidateId].map((id) => report.get(id)?.candidateType);
      s.route = types.includes('relay') ? 'relay' : types.every(Boolean) ? 'direct' : null;
    }
    return s;
  }

  // Keeps the samples of the last minute, plus the first one of the session.
  function pushLinkSample(hist, sample) {
    const prev = hist.all[hist.all.length - 1];
    // A counter going backwards means the stream restarted: measure from scratch.
    if (prev && (sample.received < prev.received || (sample.freezes != null && prev.freezes != null && sample.freezes < prev.freezes))) {
      hist.all = [sample];
      hist.first = sample;
      return;
    }
    hist.all.push(sample);
    hist.first ??= sample;
    while (hist.all.length > 1 && sample.t - hist.all[0].t > LINK_HISTORY_MS) hist.all.shift();
  }

  const pct = (lost, got) => (lost + got > 0 ? (100 * Math.max(0, lost)) / (lost + got) : 0);
  const freezesOf = (a, b) => (b.freezes != null ? b.freezes - (a.freezes ?? 0) : b.dropped - a.dropped); // no freezeCount: dropped frames stand in
  const fmt = (n, d = 1) => n.toFixed(d).replace('.', ',');

  // Numbers over the last ~10 s and the whole session, plus a plain-words verdict.
  function summarizeLink(hist) {
    const last = hist.all[hist.all.length - 1];
    if (!last || !hist.first || last === hist.first) return null;
    const win = hist.all.find((x) => last.t - x.t <= LINK_WINDOW_MS) ?? hist.all[0];
    const minute = hist.all[0];
    const bufMs = (a) => (last.jbCount > a.jbCount ? (1000 * (last.jbDelay - a.jbDelay)) / (last.jbCount - a.jbCount) : null);
    const out = {
      fps: last.fps, w: last.w, h: last.h, jitterMs: last.jitterMs, rttMs: last.rttMs, route: last.route,
      estimated: last.freezes == null,
      freezesMinute: freezesOf(minute, last),
      freezesSession: freezesOf(hist.first, last),
      freezeSecSession: (last.freezeMs - hist.first.freezeMs) / 1000,
      lossWindow: pct(last.lost - win.lost, last.received - win.received),
      lossSession: pct(last.lost - hist.first.lost, last.received - hist.first.received),
      bufferWindowMs: bufMs(win),
      bufferSessionMs: bufMs(hist.first),
      nack: last.nack - hist.first.nack,
      pli: last.pli - hist.first.pli,
      fir: last.fir - hist.first.fir,
    };
    // Audio jitter over the window when there is audio; otherwise video jitter only counts together with some loss.
    const aj = hist.all.filter((x) => x.t >= win.t && x.audioJitterMs != null).map((x) => x.audioJitterMs);
    out.jitterWindowMs = aj.length ? aj.reduce((a, b) => a + b, 0) / aj.length : null;
    const jittery = out.jitterWindowMs != null ? out.jitterWindowMs >= 30 : (out.jitterMs ?? 0) >= 30 && out.lossWindow >= 1;
    const wobbly = out.lossWindow >= 2 || jittery;
    const lowFps = out.fps != null && out.fps < 15 && out.lossWindow < 1;
    out.keyframesWindow = last.pli - win.pli + (last.fir - win.fir);
    const stalled = lowFps && out.keyframesWindow > 0; // asking for key frames while the picture is stuck: a real stall
    const reasons = [];
    if (wobbly) reasons.push('A internet entre vocês está oscilando');
    else if (lowFps) reasons.push('Quem compartilha está enviando poucos quadros (veja o Desempenho dele)');
    if (out.route === 'relay') reasons.push('Conexão passando por um servidor intermediário');
    out.reasons = reasons;
    out.good = out.freezesMinute === 0 && !wobbly && !stalled;
    out.idle = lowFps && !wobbly && !stalled; // few frames and no loss: a still screen also counts as "freezes", so do not call it unstable
    const size = out.h ? `${out.h}p` : null;
    out.line = out.idle
      ? ['Poucos quadros', size, `${Math.round(out.fps)} fps`, out.freezesMinute > 0 && `${out.freezesMinute} travadas no último minuto`].filter(Boolean).join(' · ') + ' (normal se a tela estiver parada)'
      : out.good
      ? ['Boa', size, out.fps != null && `${Math.round(out.fps)} fps`, `${out.freezesSession} travadas na sessão`].filter(Boolean).join(' · ')
      : ['Instável', out.freezesMinute > 0 && `${out.freezesMinute} travadas no último minuto`, out.lossWindow >= 0.1 && `perda ${fmt(out.lossWindow)}%`, !out.freezesMinute && out.lossWindow < 0.1 && size].filter(Boolean).join(' · ');
    return out;
  }

  // Everything, for the user to paste in a message.
  function linkReport(o) {
    const n = (v, d = 0, u = '') => (v == null ? '?' : fmt(v, d) + u);
    return [
      `Conexão: ${o.line}`,
      ...o.reasons,
      `Vídeo: ${o.w ?? '?'}×${o.h ?? '?'} · ${n(o.fps, 0)} fps`,
      `Travadas${o.estimated ? ' (estimadas por quadros descartados)' : ''}: ${o.freezesMinute} no último minuto · ${o.freezesSession} na sessão (${fmt(o.freezeSecSession)} s paradas)`,
      `Perda de pacotes: ${fmt(o.lossWindow)}% nos últimos 10 s · ${fmt(o.lossSession)}% na sessão`,
      `Oscilação (jitter): ${n(o.jitterMs, 1, ' ms')}`,
      `Atraso do buffer: ${n(o.bufferWindowMs, 0, ' ms')} nos últimos 10 s · ${n(o.bufferSessionMs, 0, ' ms')} na sessão`,
      `Pedidos de reenvio (NACK): ${o.nack} · quadro-chave (PLI/FIR): ${o.pli}/${o.fir}`,
      `RTT: ${n(o.rttMs, 0, ' ms')} · rota: ${o.route === 'relay' ? 'por servidor (relay)' : o.route === 'direct' ? 'direta' : '?'}`,
    ].join('\n');
  }

  const api = {
    JITTER_BUFFER_MS,
    linkSample,
    pushLinkSample,
    summarizeLink,
    linkReport,
    createRoomCode,
    normalizeRoomCode,
    extractRoomCode,
    describeCodeProblem,
    peerIdFor,
    sanitizeName,
    QUALITY,
    DEFAULT_QUALITY,
    qualityFor,
    tuneSdp,
    AUDIO_BPS,
    parseViewersMessage,
    isKickedMessage,
    PROTOCOL,
    protocolOf,
    parseRefusal,
    refusalText,
    MAX_LISTED,
    Broadcaster,
    RoomHost,
    sharerPeerId,
    isSharerPeerId,
    cameraPeerId,
    isCameraPeerId,
    MAX_CAMERAS,
    CAMERA,
    parseRoomMessage,
    parseMemberMessage,
    parseKickNotice,
    nextHost,
    watchConnection,
    errorMessage,
    CODE_LEN,
    NAME_MAX,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Telao = api;
})(typeof window !== 'undefined' ? window : globalThis);
