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
  const QUALITY = {
    '1080p60': { label: '1920×1080 · 60 fps', width: 1920, height: 1080, fps: 60, kbps: 8000 },
    '1080p30': { label: '1920×1080 · 30 fps', width: 1920, height: 1080, fps: 30, kbps: 5000 },
    '720p60': { label: '1280×720 · 60 fps', width: 1280, height: 720, fps: 60, kbps: 5000 },
    '720p30': { label: '1280×720 · 30 fps', width: 1280, height: 720, fps: 30, kbps: 2500 },
    '480p30': { label: '854×480 · 30 fps (internet fraca)', width: 854, height: 480, fps: 30, kbps: 1200 },
  };
  const DEFAULT_QUALITY = '1080p60';
  const qualityFor = (key) => (Object.hasOwn(QUALITY, key) ? QUALITY[key] : QUALITY[DEFAULT_QUALITY]);

  // Host side: every viewer opens a data connection; the host answers by calling it with the stream.
  class Broadcaster {
    constructor(peer, stream, { onViewers = () => {}, onCall = () => {} } = {}) {
      this.peer = peer;
      this.stream = stream;
      this.onViewers = onViewers;
      this.onCall = onCall;
      this.calls = new Map();
      this.names = new Map();
      this.stopped = false;
      peer.on('connection', (conn) => this.#accept(conn));
    }

    get viewers() {
      return this.calls.size;
    }

    get viewerNames() {
      return [...this.names.values()];
    }

    #accept(conn) {
      conn.on('open', () => {
        if (this.stopped || this.calls.has(conn.peer)) return;
        const call = this.peer.call(conn.peer, this.stream);
        this.calls.set(conn.peer, call);
        this.names.set(conn.peer, sanitizeName(conn.metadata?.name));
        this.onCall(call);
        this.onViewers(this.viewerNames);
        const drop = () => {
          if (this.calls.get(conn.peer) !== call) return;
          this.calls.delete(conn.peer);
          this.names.delete(conn.peer);
          call.close();
          conn.close();
          this.onViewers(this.viewerNames);
        };
        call.on('close', drop);
        call.on('error', drop);
        conn.on('close', drop);
      });
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      for (const call of this.calls.values()) call.close();
      this.calls.clear();
      this.names.clear();
      this.stream.getTracks().forEach((t) => t.stop());
      this.peer.destroy();
      this.onViewers([]);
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
    Broadcaster,
    errorMessage,
    CODE_LEN,
    NAME_MAX,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Telao = api;
})(typeof window !== 'undefined' ? window : globalThis);
