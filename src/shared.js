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

  // Host side: every viewer opens a data connection; the host answers by calling it with the stream.
  class Broadcaster {
    constructor(peer, stream, { onViewers = () => {}, onCall = () => {} } = {}) {
      this.peer = peer;
      this.stream = stream;
      this.onViewers = onViewers;
      this.onCall = onCall;
      this.calls = new Map();
      this.stopped = false;
      peer.on('connection', (conn) => this.#accept(conn));
    }

    get viewers() {
      return this.calls.size;
    }

    #accept(conn) {
      conn.on('open', () => {
        if (this.stopped || this.calls.has(conn.peer)) return;
        const call = this.peer.call(conn.peer, this.stream);
        this.calls.set(conn.peer, call);
        this.onCall(call);
        this.onViewers(this.viewers);
        const drop = () => {
          if (this.calls.get(conn.peer) !== call) return;
          this.calls.delete(conn.peer);
          call.close();
          conn.close();
          this.onViewers(this.viewers);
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
      this.stream.getTracks().forEach((t) => t.stop());
      this.peer.destroy();
      this.onViewers(0);
    }
  }

  const ERRORS = {
    'peer-unavailable': 'Código não encontrado. Confira o código e se a transmissão ainda está no ar.',
    network: 'Sem conexão com o servidor de sinalização. Verifique a internet.',
    'server-error': 'O servidor de sinalização não respondeu. Tente de novo em instantes.',
    'unavailable-id': 'Esse código já está em uso. Pare e comece a transmitir de novo.',
  };
  const errorMessage = (type) => ERRORS[type] || 'Algo deu errado na conexão. Tente de novo.';

  const api = { createRoomCode, normalizeRoomCode, peerIdFor, Broadcaster, errorMessage, CODE_LEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Telao = api;
})(typeof window !== 'undefined' ? window : globalThis);
