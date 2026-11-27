const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRoomCode, normalizeRoomCode, peerIdFor, sanitizeName, QUALITY, DEFAULT_QUALITY, qualityFor, parseViewersMessage, isKickedMessage, MAX_LISTED, Broadcaster, errorMessage, CODE_LEN, NAME_MAX } = require('../src/shared');
const { windowHandleFrom } = require('../src/winaudio');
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
  constructor(peer, metadata) { super(); this.peer = peer; this.metadata = metadata; this.closed = false; this.sent = []; }
  send(msg) { if (this.closed) throw new Error('closed'); this.sent.push(msg); }
  close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
}
class FakeCall extends EventEmitter {
  constructor(to, stream) {
    super(); this.to = to; this.closed = false;
    const senders = stream.getTracks().map((track) => ({ track, replaceTrack(t) { this.track = t; return Promise.resolve(); } }));
    this.peerConnection = { getSenders: () => senders };
  }
  close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
}
class FakePeer extends EventEmitter {
  constructor() { super(); this.calls = []; this.destroyed = false; }
  call(to, stream) { const c = new FakeCall(to, stream); c.stream = stream; this.calls.push(c); return c; }
  destroy() { this.destroyed = true; }
}
const fakeTrack = (kind) => ({ kind, stopped: false, stop() { this.stopped = true; } });
const fakeStream = () => {
  const track = fakeTrack('video');
  const audio = fakeTrack('audio');
  return { track, audio, getTracks: () => [track, audio] };
};

function setup() {
  const peer = new FakePeer();
  const stream = fakeStream();
  const counts = [];
  const tuned = [];
  const entries = [];
  const b = new Broadcaster(peer, stream, { onViewers: (n, e) => { counts.push(n); entries.push(e); }, onCall: (c) => tuned.push(c), kickCloseDelayMs: 0 });
  const join = (id, name) => { const conn = new FakeConn(id, name === undefined ? undefined : { name }); peer.emit('connection', conn); conn.emit('open'); return conn; };
  return { peer, stream, counts, entries, tuned, b, join };
}

test('each viewer that opens a connection gets called with the stream and tuned', () => {
  const { peer, stream, counts, tuned, b, join } = setup();
  join('v1', 'Ana');
  join('v2', 'Beto');
  assert.deepEqual(peer.calls.map((c) => c.to), ['v1', 'v2']);
  assert.ok(peer.calls.every((c) => c.stream === stream));
  assert.equal(tuned.length, 2);
  assert.equal(b.viewers, 2);
  assert.deepEqual(counts, [['Ana'], ['Ana', 'Beto']]);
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
  const c1 = join('v1', 'Ana');
  join('v2', 'Beto');
  c1.close();
  assert.equal(b.viewers, 1);
  assert.ok(peer.calls[0].closed);
  peer.calls[1].emit('error', new Error('ice failed'));
  assert.equal(b.viewers, 0);
  assert.deepEqual(counts, [['Ana'], ['Ana', 'Beto'], ['Beto'], []]);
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
  assert.deepEqual(counts.at(-1), []);
  assert.deepEqual(b.viewerNames, []);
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

test('viewer names are sanitized: missing, blank, huge or hostile metadata never reaches the UI raw', () => {
  const { b, join } = setup();
  join('v1'); // old client, no metadata
  join('v2', '   ');
  join('v3', '<img src=x onerror=alert(1)>');
  join('v4', 'x'.repeat(500));
  join('v5', { toString: () => 'obj' });
  const names = b.viewerNames;
  assert.deepEqual(names.slice(0, 2), ['Anônimo', 'Anônimo']);
  assert.equal(names[2], '<img src=x onerror=alert(1)>'.slice(0, NAME_MAX)); // rendered with textContent
  assert.equal(names[3].length, NAME_MAX);
  assert.equal(names[4], 'obj');
});

test('sanitizeName trims, collapses spaces, drops control chars and cuts by characters, not bytes', () => {
  assert.equal(sanitizeName('  Ana   Paula \n'), 'Ana Paula');
  assert.equal(sanitizeName('Be\u0000to​'), 'Beto');
  assert.equal(sanitizeName('😀'.repeat(30)), '😀'.repeat(NAME_MAX));
  assert.equal(sanitizeName(null), 'Anônimo');
  assert.equal(sanitizeName('​​'), 'Anônimo');
});

test('quality presets are sane and unknown keys fall back to the default', () => {
  for (const [key, q] of Object.entries(QUALITY)) {
    assert.ok(q.width > q.height && q.fps > 0 && q.kbps > 0 && q.label, key);
  }
  assert.equal(qualityFor('720p30'), QUALITY['720p30']);
  assert.equal(qualityFor('nope'), QUALITY[DEFAULT_QUALITY]);
  assert.equal(DEFAULT_QUALITY, 'auto');
  assert.ok(QUALITY.auto.auto && !QUALITY['720p30'].auto);
  assert.equal(qualityFor(undefined), QUALITY[DEFAULT_QUALITY]);
});

test('windowHandleFrom only accepts window source ids with a numeric handle', () => {
  assert.equal(windowHandleFrom('window:131234:0'), '131234');
  assert.equal(windowHandleFrom('screen:0:0'), null);
  assert.equal(windowHandleFrom('window:12; calc:0'), null);
  assert.equal(windowHandleFrom('window:12:0 & calc'), null);
  assert.equal(windowHandleFrom(undefined), null);
});

test('every viewer receives the current viewer list whenever it changes', () => {
  const { b, join } = setup();
  const a = join('v1', 'Ana');
  const c = join('v2', 'Beto');
  assert.deepEqual(a.sent.at(-1), { type: 'viewers', names: ['Ana', 'Beto'] });
  assert.deepEqual(c.sent.at(-1), { type: 'viewers', names: ['Ana', 'Beto'] });
  a.close();
  assert.deepEqual(c.sent.at(-1), { type: 'viewers', names: ['Beto'] });
  const sentBefore = a.sent.length;
  join('v3', 'Carol');
  assert.equal(a.sent.length, sentBefore); // the one who left gets nothing more
  assert.deepEqual(b.viewerNames, ['Beto', 'Carol']);
});

test('a viewer whose send throws does not break the update for the others', () => {
  const { join } = setup();
  const a = join('v1', 'Ana');
  a.send = () => { throw new Error('channel closing'); };
  const c = join('v2', 'Beto');
  assert.deepEqual(c.sent.at(-1), { type: 'viewers', names: ['Ana', 'Beto'] });
});

test('replaceStream swaps video and audio on every live call, stops old tracks, serves new joiners', async () => {
  const { peer, stream, b, join } = setup();
  join('v1', 'Ana');
  join('v2', 'Beto');
  const next = fakeStream();
  await b.replaceStream(next);
  for (const call of peer.calls) {
    const tracks = call.peerConnection.getSenders().map((s) => s.track);
    assert.deepEqual(tracks, [next.track, next.audio]);
  }
  assert.ok(stream.track.stopped && stream.audio.stopped);
  assert.ok(!next.track.stopped && !next.audio.stopped);
  join('v3', 'Carol');
  assert.equal(peer.calls.at(-1).stream, next);
});

test('replaceStream keeps tracks shared by both streams alive (e.g. the silent audio track)', async () => {
  const { stream, b } = setup();
  const next = { track: fakeTrack('video'), getTracks: () => [next.track, stream.audio] };
  await b.replaceStream(next);
  assert.ok(stream.track.stopped);
  assert.ok(!stream.audio.stopped);
});

test('a viewer joining while a switch is in flight gets the new stream', async () => {
  const { peer, b, join } = setup();
  join('v1', 'Ana');
  const next = fakeStream();
  const pending = b.replaceStream(next);
  join('v2', 'Beto'); // arrives before the track swaps settle
  await pending;
  assert.equal(peer.calls.at(-1).stream, next);
  assert.deepEqual(peer.calls[0].peerConnection.getSenders().map((s) => s.track), [next.track, next.audio]);
});

test('parseViewersMessage accepts only the expected shape and sanitizes names', () => {
  assert.deepEqual(parseViewersMessage({ type: 'viewers', names: [' Ana ', '', '<b>x</b>'] }), ['Ana', 'Anônimo', '<b>x</b>']);
  assert.equal(parseViewersMessage({ type: 'viewers', names: 'Ana' }), null);
  assert.equal(parseViewersMessage({ type: 'other', names: [] }), null);
  assert.equal(parseViewersMessage('viewers'), null);
  assert.equal(parseViewersMessage(null), null);
  assert.equal(parseViewersMessage({ type: 'viewers', names: Array(500).fill('x') }).length, MAX_LISTED);
});

test('host can kick a viewer: they are told, their video is cut, everyone else sees the new list', async () => {
  const { peer, b, entries, join } = setup();
  const ana = join('v1', 'Ana');
  const beto = join('v2', 'Beto');
  assert.deepEqual(entries.at(-1), [{ id: 'v1', name: 'Ana' }, { id: 'v2', name: 'Beto' }]);
  assert.equal(b.kick('v1'), true);
  assert.deepEqual(ana.sent.at(-1), { type: 'kicked' });
  assert.ok(peer.calls[0].closed);
  assert.deepEqual(b.viewerNames, ['Beto']);
  assert.deepEqual(beto.sent.at(-1), { type: 'viewers', names: ['Beto'] });
  assert.ok(!ana.closed); // the channel closes a moment later, so the message gets there
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(ana.closed);
  assert.equal(b.kick('v1'), false); // already gone
  assert.equal(b.kick('nobody'), false);
});

test('kicking someone whose channel already broke still removes them', () => {
  const { b, join } = setup();
  const ana = join('v1', 'Ana');
  ana.send = () => { throw new Error('closed'); };
  assert.equal(b.kick('v1'), true);
  assert.deepEqual(b.viewerNames, []);
});

test('isKickedMessage recognizes only the kick notice', () => {
  assert.ok(isKickedMessage({ type: 'kicked' }));
  assert.ok(!isKickedMessage({ type: 'viewers', names: [] }));
  assert.ok(!isKickedMessage(null));
  assert.ok(!isKickedMessage('kicked'));
});
