// Logic shared by the renderer (loaded as a plain <script>) and the Node tests.
(function (root) {
  const PREFIX = 'telao-';
  // 32 chars, no i/o/0/1, so `byte & 31` has no modulo bias and codes are easy to read aloud.
  const ALPHABET = 'abcdefghjklmnpqrstuvwxyz23456789';
  const CODE_LEN = 10; // 50 bits: unguessable for a code shared among friends

  function createRoomCode(randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))) {
    return Array.from(randomBytes(CODE_LEN), (b) => ALPHABET[b & 31]).join('');
  }

  // Accepts what friends actually paste: spaces, caps, dashes or the full peer id.
  function normalizeRoomCode(input) {
    let code = String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (code.length === CODE_LEN + 5 && code.startsWith('telao')) code = code.slice(5);
    if (code.length !== CODE_LEN || [...code].some((c) => !ALPHABET.includes(c))) return null;
    return code;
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
  // auto: capture up to 1080p60 with a high ceiling and let WebRTC balance resolution vs fps.
  const QUALITY = {
    auto: { label: 'Automático (ajusta à internet)', width: 1920, height: 1080, fps: 60, kbps: 8000, auto: true },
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
          return `${video[1]} ${[...list.filter((p) => h264.has(p)), ...list.filter((p) => !h264.has(p))].join(' ')}`;
        }
        return l;
      })
      .join(eol);
  }

  const qualityFor = (key) => (Object.hasOwn(QUALITY, key) ? QUALITY[key] : QUALITY[DEFAULT_QUALITY]);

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
        if (this.stopped || this.calls.has(conn.peer)) return;
        const call = this.peer.call(conn.peer, this.stream, { sdpTransform: tuneSdp });
        this.calls.set(conn.peer, call);
        this.names.set(conn.peer, sanitizeName(conn.metadata?.name));
        this.conns.set(conn.peer, conn);
        this.onCall(call);
        this.#changed();
        let grace;
        const drop = () => {
          clearTimeout(grace);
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
        // PeerJS's close events often never fire when the viewer's app dies: watch the connection itself.
        const pc = call.peerConnection;
        pc?.addEventListener('connectionstatechange', () => {
          clearTimeout(grace);
          if (['failed', 'closed'].includes(pc.connectionState)) drop();
          else if (pc.connectionState === 'disconnected') grace = setTimeout(drop, this.disconnectGraceMs);
        });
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
    // Both streams always carry one video and one audio track (silent if needed), so kinds match.
    async replaceStream(next) {
      const old = this.stream;
      this.stream = next; // viewers joining from now on get the new one
      const swaps = [];
      for (const call of this.calls.values()) {
        for (const sender of call.peerConnection?.getSenders() ?? []) {
          const kind = sender.track?.kind;
          const track = kind && next.getTracks().find((t) => t.kind === kind);
          if (track) swaps.push(sender.replaceTrack(track));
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
    'peer-unavailable': 'Código não encontrado. Confira o código e se a transmissão ainda está no ar.',
    network: 'Sem conexão com o servidor de sinalização. Verifique a internet.',
    'server-error': 'O servidor de sinalização não respondeu. Tente de novo em instantes.',
    'unavailable-id': 'Esse código já está em uso. Pare e comece a transmitir de novo.',
  };
  const errorMessage = (type) => ERRORS[type] || 'Algo deu errado na conexão. Tente de novo.';

  const api = {
    createRoomCode,
    normalizeRoomCode,
    peerIdFor,
    sanitizeName,
    QUALITY,
    DEFAULT_QUALITY,
    qualityFor,
    tuneSdp,
    AUDIO_BPS,
    parseViewersMessage,
    isKickedMessage,
    MAX_LISTED,
    Broadcaster,
    errorMessage,
    CODE_LEN,
    NAME_MAX,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Telao = api;
})(typeof window !== 'undefined' ? window : globalThis);
