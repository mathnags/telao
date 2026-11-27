const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRoomCode, normalizeRoomCode, peerIdFor, Broadcaster, errorMessage, CODE_LEN } = require('../src/shared');
const { buildIceServers } = require('../src/ice');

test('room codes are 10 chars from the unambiguous alphabet and survive normalization', () => {
  for (let i = 0; i < 500; i++) {
    const code = createRoomCode();
    assert.equal(code.length, CODE_LEN);
    assert.match(code, /^[a-hj-np-z2-9]+$/);
    assert.equal(normalizeRoomCode(code), code);
  }
});

test('room code maps every byte value without bias (byte & 31)', () => {
  const code = createRoomCode(() => Uint8Array.from([0, 31, 32, 255, 1, 2, 3, 4, 5, 6]));
  assert.equal(code, 'a9a9bcdefg');
});

test('normalizeRoomCode accepts what people paste and rejects junk', () => {
  assert.equal(normalizeRoomCode('  K7MQ-2XPA-9D '), 'k7mq2xpa9d');
  assert.equal(normalizeRoomCode('k7mq 2xpa 9d'), 'k7mq2xpa9d');
  assert.equal(normalizeRoomCode(peerIdFor('k7mq2xpa9d')), 'k7mq2xpa9d');
  assert.equal(normalizeRoomCode('k7mq2xpa9'), null); // too short
  assert.equal(normalizeRoomCode('k7mq2xpa9dd'), null); // too long
  assert.equal(normalizeRoomCode('k7mq2xpa9o'), null); // 'o' is not in the alphabet
  assert.equal(normalizeRoomCode(''), null);
  assert.equal(normalizeRoomCode(undefined), null);
});

// Minimal fakes of the PeerJS objects the Broadcaster touches.
class FakeConn extends EventEmitter {
  constructor(peer) { super(); this.peer = peer; this.closed = false; }
  close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
}
class FakeCall extends EventEmitter {
  constructor(to) { super(); this.to = to; this.closed = false; }
  close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
}
class FakePeer extends EventEmitter {
  constructor() { super(); this.calls = []; this.destroyed = false; }
  call(to, stream) { const c = new FakeCall(to); c.stream = stream; this.calls.push(c); return c; }
  destroy() { this.destroyed = true; }
}
const fakeStream = () => {
  const track = { stopped: false, stop() { this.stopped = true; } };
  return { track, getTracks: () => [track] };
};

function setup() {
  const peer = new FakePeer();
  const stream = fakeStream();
  const counts = [];
  const tuned = [];
  const b = new Broadcaster(peer, stream, { onViewers: (n) => counts.push(n), onCall: (c) => tuned.push(c) });
  const join = (id) => { const conn = new FakeConn(id); peer.emit('connection', conn); conn.emit('open'); return conn; };
  return { peer, stream, counts, tuned, b, join };
}

test('each viewer that opens a connection gets called with the stream and tuned', () => {
  const { peer, stream, counts, tuned, b, join } = setup();
  join('v1');
  join('v2');
  assert.deepEqual(peer.calls.map((c) => c.to), ['v1', 'v2']);
  assert.ok(peer.calls.every((c) => c.stream === stream));
  assert.equal(tuned.length, 2);
  assert.equal(b.viewers, 2);
  assert.deepEqual(counts, [1, 2]);
});

test('duplicate open from the same viewer does not create a second call', () => {
  const { peer, b, join } = setup();
  const conn = join('v1');
  conn.emit('open');
  assert.equal(peer.calls.length, 1);
  assert.equal(b.viewers, 1);
});

test('viewer leaving (data conn or call closes) drops it once and closes the other side', () => {
  const { peer, counts, b, join } = setup();
  const c1 = join('v1');
  join('v2');
  c1.close();
  assert.equal(b.viewers, 1);
  assert.ok(peer.calls[0].closed);
  peer.calls[1].emit('error', new Error('ice failed'));
  assert.equal(b.viewers, 0);
  assert.deepEqual(counts, [1, 2, 1, 0]);
});

test('a viewer can rejoin with the same id after leaving', () => {
  const { peer, b, join } = setup();
  join('v1').close();
  join('v1');
  assert.equal(peer.calls.length, 2);
  assert.equal(b.viewers, 1);
});

test('stop closes every call, stops capture, destroys the peer and ignores late viewers', () => {
  const { peer, stream, counts, b, join } = setup();
  join('v1');
  join('v2');
  b.stop();
  assert.ok(peer.calls.every((c) => c.closed));
  assert.ok(stream.track.stopped);
  assert.ok(peer.destroyed);
  assert.equal(b.viewers, 0);
  assert.equal(counts.at(-1), 0);
  join('late');
  assert.equal(peer.calls.length, 2);
  b.stop(); // idempotent
});

test('errorMessage has a friendly default', () => {
  assert.match(errorMessage('peer-unavailable'), /Código não encontrado/);
  assert.match(errorMessage('whatever'), /Tente de novo/);
});

test('ICE: STUN only by default; TURN added from env and validated', () => {
  assert.equal(buildIceServers({}).length, 1);
  const servers = buildIceServers({ TURN_URLS: 'turn:a.example:3478, turns:a.example:443', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' });
  assert.deepEqual(servers[1], { urls: ['turn:a.example:3478', 'turns:a.example:443'], username: 'u', credential: 'p' });
  assert.throws(() => buildIceServers({ TURN_URLS: 'turn:a.example' }), /TURN_USERNAME/);
  assert.throws(() => buildIceServers({ TURN_URLS: 'http://x', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' }), /turn:/);
});
