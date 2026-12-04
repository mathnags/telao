const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRoomCode, normalizeRoomCode, extractRoomCode, describeCodeProblem, peerIdFor, sanitizeName, QUALITY, DEFAULT_QUALITY, qualityFor, parseViewersMessage, isKickedMessage, MAX_LISTED, Broadcaster, errorMessage, CODE_LEN, NAME_MAX, tuneSdp, AUDIO_BPS } = require('../src/shared');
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
    this.peerConnection = Object.assign(new EventTarget(), { getSenders: () => senders, connectionState: 'new' });
  }
  setState(state) { this.peerConnection.connectionState = state; this.peerConnection.dispatchEvent(new Event('connectionstatechange')); }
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
  const b = new Broadcaster(peer, stream, { onViewers: (n, e) => { counts.push(n); entries.push(e); }, onCall: (c) => tuned.push(c), kickCloseDelayMs: 0, disconnectGraceMs: 20 });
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

test('a viewer whose connection fails or stays disconnected is dropped without PeerJS close events', async () => {
  const { peer, b, join } = setup();
  join('v1', 'Ana');
  join('v2', 'Beto');
  join('v3', 'Caio');
  peer.calls[0].setState('failed');
  assert.deepEqual(b.viewerNames, ['Beto', 'Caio']);
  peer.calls[1].setState('disconnected'); // app closed: never comes back
  peer.calls[2].setState('disconnected'); // network blip: recovers within the grace period
  peer.calls[2].setState('connected');
  assert.equal(b.viewers, 2);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(b.viewerNames, ['Caio']);
  assert.ok(peer.calls[1].closed);
});

test('tuneSdp asks Opus for stereo at 128 kbps and lists H.264 first', () => {
  const sdp = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1;stereo=0',
    'm=video 9 UDP/TLS/RTP/SAVPF 96 97 102 103',
    'a=rtpmap:96 VP8/90000',
    'a=rtpmap:97 rtx/90000',
    'a=rtpmap:102 H264/90000',
    'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f',
    '',
  ].join('\r\n');
  const out = tuneSdp(sdp).split('\r\n');
  assert.equal(out[3], `a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=${AUDIO_BPS}`);
  assert.equal(out[4], 'm=video 9 UDP/TLS/RTP/SAVPF 102 96 97 103');
  assert.equal(out[8], 'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f'); // video fmtp untouched
  assert.equal(tuneSdp(tuneSdp(sdp)), tuneSdp(sdp)); // offer + answer both pass through it: idempotent
  const h264s = [
    'm=video 9 X 96 100 101 102',
    'a=rtpmap:96 VP8/90000',
    'a=rtpmap:100 H264/90000',
    'a=fmtp:100 packetization-mode=0;profile-level-id=42e01f',
    'a=rtpmap:101 H264/90000',
    'a=fmtp:101 packetization-mode=1;profile-level-id=640c1f',
    'a=rtpmap:102 H264/90000',
    'a=fmtp:102 packetization-mode=1;profile-level-id=42e01f',
  ].join('\n');
  assert.equal(tuneSdp(h264s).split('\n')[0], 'm=video 9 X 101 102 100 96'); // mode 1 in Chromium's order (no 42e01f bias: GPU), mode 0, then VP8
  const plain = 'v=0\nm=video 9 X 96\na=rtpmap:96 VP8/90000';
  assert.equal(tuneSdp(plain), plain); // nothing to tune (no Opus, no H.264): identical, line endings kept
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
  assert.match(errorMessage('peer-unavailable'), /Sala não encontrada/);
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

test('a kicked viewer is never served again by that broadcast, even if kicked before connecting', () => {
  const { peer, b, join } = setup();
  join('v1', 'Ana');
  b.kick('v1');
  const back = join('v1', 'Ana');
  assert.ok(back.closed);
  assert.equal(peer.calls.length, 1);
  assert.equal(b.kick('v2'), false); // not watching (yet)
  assert.ok(join('v2', 'Beto').closed);
  join('v3', 'Caio'); // anyone else still gets in
  assert.deepEqual(b.viewerNames, ['Caio']);
});

test('isKickedMessage recognizes only the kick notice', () => {
  assert.ok(isKickedMessage({ type: 'kicked' }));
  assert.ok(!isKickedMessage({ type: 'viewers', names: [] }));
  assert.ok(!isKickedMessage(null));
  assert.ok(!isKickedMessage('kicked'));
});

// ---------- room ----------
const shared = require('../src/shared');
const CODE = 'k7mq2xpa9d';
const SHARE_A = shared.sharerPeerId(CODE, 'abcdefghjk');
const SHARE_B = shared.sharerPeerId(CODE, 'mnpqrstuvw');
const CAM_A = shared.cameraPeerId(CODE, 'abcdefghjk');
const camOf = (i) => shared.cameraPeerId(CODE, 'abcdefghj' + 'kmnpqrstuv'[i]);

function roomSetup() {
  const peer = new FakePeer();
  const snaps = [];
  const room = new shared.RoomHost(peer, CODE, 'owner', { onChange: (s) => snaps.push(s), kickCloseDelayMs: 0, disconnectGraceMs: 20 });
  const join = (id, name) => {
    const conn = new FakeConn(id, { name, protocol: shared.PROTOCOL });
    conn.peerConnection = Object.assign(new EventTarget(), { connectionState: 'new' });
    peer.emit('connection', conn);
    conn.emit('open');
    return conn;
  };
  const last = () => snaps.at(-1);
  return { peer, room, join, last };
}

test('protocol: 2 since cameras; absent counts as 1, refusal text depends on who is older', () => {
  assert.equal(shared.PROTOCOL, 2);
  assert.equal(shared.protocolOf({ name: 'Ana' }), 1);
  assert.equal(shared.protocolOf(undefined), 1);
  assert.equal(shared.protocolOf({ protocol: 999 }), 999);
  assert.equal(shared.parseRefusal({ type: 'room' }), null);
  assert.equal(shared.parseRefusal({ type: 'refused', protocol: 2 }), 2);
  assert.match(shared.refusalText(shared.PROTOCOL + 1), /^O seu Telão está desatualizado/);
  assert.match(shared.refusalText(shared.PROTOCOL - 1), /^O Telão de quem criou a sala está desatualizado/);
  assert.match(shared.refusalText(shared.PROTOCOL), /em versões diferentes/);
});

test('room host refuses another protocol (0.6.x included: absent or 1), keeps them out and tells the host', () => {
  const { peer, last, room } = roomSetup();
  const refused = [];
  room.onRefused = (n) => refused.push(n);
  const mk = (id, metadata) => {
    const conn = new FakeConn(id, metadata);
    conn.peerConnection = Object.assign(new EventTarget(), { connectionState: 'new' });
    peer.emit('connection', conn);
    conn.emit('open');
    return conn;
  };
  const ok = mk('ok', { name: 'Ana', protocol: shared.PROTOCOL });
  assert.deepEqual(last().members.map((m) => m.id), ['ok']);
  const older = mk('old', { name: 'Velho' }); // 0.6.5: no protocol field
  const v066 = mk('v066', { name: 'Bia', protocol: 1 });
  const bad = mk('bad', { name: 'Zé', protocol: 999 });
  for (const c of [older, v066, bad]) assert.deepEqual(c.sent, [{ type: 'refused', protocol: shared.PROTOCOL }]);
  assert.deepEqual(last().members.map((m) => m.id), ['ok']);
  assert.deepEqual(refused, ['Velho', 'Bia', 'Zé']);
  assert.deepEqual(ok.sent.at(-1).members.map((m) => m.id), ['ok']);
});

test('sharer peer ids live inside the room and are checked strictly', () => {
  assert.ok(shared.isSharerPeerId(CODE, SHARE_A));
  assert.ok(!shared.isSharerPeerId('zzzzzzzzzz', SHARE_A)); // another room
  assert.ok(!shared.isSharerPeerId(CODE, peerIdFor(CODE))); // the room itself
  assert.ok(!shared.isSharerPeerId(CODE, SHARE_A + 'x'));
  assert.ok(!shared.isSharerPeerId(CODE, shared.sharerPeerId(CODE, 'ABCDEFGHJK')));
  assert.ok(!shared.isSharerPeerId(CODE, 42));
});

test('room host lists members in join order, shares and unshares, and everyone gets the snapshot', () => {
  const { join, last } = roomSetup();
  const owner = join('owner', 'Ana');
  const beto = join('beto', 'Beto\u0000');
  beto.emit('data', { type: 'share', peerId: SHARE_A, label: '  VALORANT  ' });
  assert.deepEqual(last(), {
    type: 'room',
    hostId: 'owner',
    members: [{ id: 'owner', name: 'Ana' }, { id: 'beto', name: 'Beto' }],
    sharers: [{ id: 'beto', name: 'Beto', peerId: SHARE_A, label: 'VALORANT' }],
    cameras: [],
  });
  assert.deepEqual(owner.sent.at(-1), last());
  owner.emit('data', { type: 'share', peerId: SHARE_A, label: 'stolen' }); // someone else's sharer id
  owner.emit('data', { type: 'share', peerId: 'telao-other', label: 'x' }); // outside the room
  assert.equal(last().sharers.length, 1);
  beto.emit('data', { type: 'unshare' });
  assert.deepEqual(last().sharers, []);
});

test('room host drops members that leave or whose connection dies; the room stays open with nobody sharing', async () => {
  const { join, last } = roomSetup();
  join('owner', 'Ana');
  const beto = join('beto', 'Beto');
  const caio = join('caio', 'Caio');
  caio.emit('data', { type: 'share', peerId: SHARE_B, label: 'x' });
  beto.close();
  assert.deepEqual(last().members.map((m) => m.id), ['owner', 'caio']);
  caio.peerConnection.connectionState = 'disconnected';
  caio.peerConnection.dispatchEvent(new Event('connectionstatechange'));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(last(), { type: 'room', hostId: 'owner', members: [{ id: 'owner', name: 'Ana' }], sharers: [], cameras: [] });
});

test('the room host can kick (members cannot ask for it); the kicked member is told and sharers are asked to cut them', () => {
  const { join, last, room } = roomSetup();
  join('owner', 'Ana');
  const beto = join('beto', 'Beto');
  const caio = join('caio', 'Caio');
  beto.emit('data', { type: 'kick', peerId: 'caio' }); // not a member message
  assert.equal(last().members.length, 3);
  assert.equal(room.kick('caio'), true);
  assert.deepEqual(caio.sent.at(-1), { type: 'kicked' });
  assert.ok(caio.sent.every((m) => m.type !== 'kick'));
  assert.ok(beto.sent.some((m) => m.type === 'kick' && m.peerId === 'caio'));
  assert.deepEqual(last().members.map((m) => m.id), ['owner', 'beto']);
  assert.equal(room.kick('owner'), false); // the owner cannot be kicked
});

test('member-side room parsing keeps only the expected shape', () => {
  const ok = shared.parseRoomMessage(
    {
      type: 'room',
      hostId: 'owner',
      members: [{ id: 'owner', name: '<b>Ana</b>' }, { id: 7 }, null],
      sharers: [{ id: 'owner', name: 'Ana', peerId: SHARE_A, label: 'x'.repeat(200) }, { id: 'b', peerId: 'telao-evil', label: 'y' }],
    },
    CODE,
  );
  assert.deepEqual(ok.members, [{ id: 'owner', name: '<b>Ana</b>' }]); // text only: rendered with textContent
  assert.equal(ok.sharers.length, 1);
  assert.equal(ok.sharers[0].label.length, 60);
  assert.equal(shared.parseRoomMessage({ type: 'room', hostId: 'x', members: 'no', sharers: [] }, CODE), null);
  assert.equal(shared.parseRoomMessage({ type: 'viewers', names: [] }, CODE), null);
  assert.equal(shared.parseKickNotice({ type: 'kick', peerId: 'caio' }), 'caio');
  assert.equal(shared.parseKickNotice({ type: 'kick', peerId: {} }), null);
});

test('the oldest member other than the host takes over; nobody left means the room ends', () => {
  const room = { hostId: 'owner', members: [{ id: 'owner' }, { id: 'beto' }, { id: 'caio' }] };
  assert.equal(shared.nextHost(room), 'beto');
  assert.equal(shared.nextHost({ hostId: 'owner', members: [{ id: 'owner' }] }), null);
  assert.equal(shared.nextHost(null), null);
});

test('a member saying goodbye leaves at once; a stopping room host tells everyone before closing', async () => {
  const { join, last, room, peer } = roomSetup();
  const owner = join('owner', 'Ana');
  const beto = join('beto', 'Beto');
  beto.emit('data', { type: 'share', peerId: SHARE_A, label: 'x' });
  beto.emit('data', { type: 'camera', peerId: CAM_A });
  beto.emit('data', { type: 'leave' });
  assert.deepEqual(last(), { type: 'room', hostId: 'owner', members: [{ id: 'owner', name: 'Ana' }], sharers: [], cameras: [] });
  room.stop();
  assert.deepEqual(owner.sent.at(-1), { type: 'host-left' });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(owner.closed && peer.destroyed);
});

test('after a handoff, a screen id from the last list stays with its owner', () => {
  const peer = new FakePeer();
  const snaps = [];
  const prev = { hostId: 'old', members: [], sharers: [{ id: 'beto', peerId: SHARE_A, name: 'Beto', label: 'x' }] };
  new shared.RoomHost(peer, CODE, 'caio', { onChange: (s) => snaps.push(s), prev });
  const join = (id) => { const c = new FakeConn(id, { name: id, protocol: shared.PROTOCOL }); peer.emit('connection', c); c.emit('open'); return c; };
  const caio = join('caio');
  caio.emit('data', { type: 'share', peerId: SHARE_A, label: 'fake' }); // Caio reconnects first and tries Beto's screen id
  assert.deepEqual(snaps.at(-1).sharers, []);
  join('beto').emit('data', { type: 'share', peerId: SHARE_A, label: 'VALORANT' });
  assert.deepEqual(snaps.at(-1).sharers, [{ id: 'beto', name: 'beto', peerId: SHARE_A, label: 'VALORANT' }]);
});

test('camera peer ids live inside the room and never pass for a screen id (and back)', () => {
  assert.ok(shared.isCameraPeerId(CODE, CAM_A));
  assert.ok(!shared.isSharerPeerId(CODE, CAM_A));
  assert.ok(!shared.isCameraPeerId(CODE, SHARE_A));
  assert.ok(!shared.isCameraPeerId('zzzzzzzzzz', CAM_A));
  assert.ok(!shared.isCameraPeerId(CODE, CAM_A + 'x'));
  assert.ok(!shared.isCameraPeerId(CODE, shared.cameraPeerId(CODE, 'ABCDEFGHJK')));
  assert.ok(!shared.isCameraPeerId(CODE, null));
});

test('camera messages: on/off are member messages; screens and cameras are independent', () => {
  assert.deepEqual(shared.parseMemberMessage({ type: 'camera', peerId: CAM_A }, CODE), { type: 'camera', peerId: CAM_A });
  assert.equal(shared.parseMemberMessage({ type: 'camera', peerId: SHARE_A }, CODE), null);
  assert.equal(shared.parseMemberMessage({ type: 'share', peerId: CAM_A, label: 'x' }, CODE), null);
  assert.deepEqual(shared.parseMemberMessage({ type: 'camera-off' }, CODE), { type: 'camera-off' });
  const { join, last } = roomSetup();
  join('owner', 'Ana');
  const beto = join('beto', 'Beto');
  beto.emit('data', { type: 'share', peerId: SHARE_A, label: 'x' });
  beto.emit('data', { type: 'camera', peerId: CAM_A });
  assert.deepEqual(last().cameras, [{ id: 'beto', name: 'Beto', peerId: CAM_A }]);
  beto.emit('data', { type: 'camera-off' });
  assert.deepEqual(last().cameras, []);
  assert.equal(last().sharers.length, 1); // turning the camera off keeps the screen on
  beto.emit('data', { type: 'camera', peerId: CAM_A });
  beto.emit('data', { type: 'unshare' });
  assert.equal(last().cameras.length, 1); // and the other way around
});

test('the room host takes 6 cameras and refuses the seventh; a freed slot can be taken', () => {
  const { join, last } = roomSetup();
  const conns = Array.from({ length: 8 }, (_, i) => join('m' + i, 'M' + i));
  for (let i = 0; i < 7; i++) conns[i].emit('data', { type: 'camera', peerId: camOf(i) });
  assert.equal(shared.MAX_CAMERAS, 6);
  assert.deepEqual(last().cameras.map((c) => c.id), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
  assert.deepEqual(conns[6].sent.at(-1), { type: 'camera-full' });
  conns[0].emit('data', { type: 'camera', peerId: camOf(0) }); // re-announcing your own camera is not a seventh
  assert.equal(last().cameras.length, 6);
  conns[0].emit('data', { type: 'camera-off' });
  conns[6].emit('data', { type: 'camera', peerId: camOf(6) });
  assert.deepEqual(last().cameras.map((c) => c.id), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
});

test('kicking a member with the camera on takes the camera off the list and frees the slot', () => {
  const { join, last, room } = roomSetup();
  join('owner', 'Ana');
  const beto = join('beto', 'Beto');
  beto.emit('data', { type: 'camera', peerId: CAM_A });
  assert.equal(last().cameras.length, 1);
  room.kick('beto');
  assert.deepEqual(last().cameras, []);
  assert.ok(!last().members.some((m) => m.id === 'beto'));
});

test('a camera Broadcaster (video only) kicks a viewer like a screen does', () => {
  const peer = new FakePeer();
  const video = fakeTrack('video');
  const b = new Broadcaster(peer, { getTracks: () => [video] }, { kickCloseDelayMs: 0 });
  const conn = new FakeConn('caio', { name: 'Caio' });
  peer.emit('connection', conn);
  conn.emit('open');
  assert.equal(b.viewers, 1);
  assert.equal(b.kick('caio'), true);
  assert.deepEqual(conn.sent.at(-1), { type: 'kicked' });
  assert.ok(peer.calls[0].closed);
  assert.equal(b.viewers, 0);
  assert.ok(!video.stopped); // the camera stays on for everyone else
});

test('member-side parsing keeps up to 6 valid cameras and tolerates a list without them', () => {
  const cams = [{ id: 'a', name: 'A ', peerId: CAM_A }, { id: 'b', peerId: SHARE_A }, { id: 'c', peerId: 'telao-evil' }, ...Array.from({ length: 8 }, (_, i) => ({ id: 'x' + i, name: 'X', peerId: camOf(i) }))];
  const snap = shared.parseRoomMessage({ type: 'room', hostId: 'a', members: [], sharers: [], cameras: cams }, CODE);
  assert.equal(snap.cameras.length, 6);
  assert.deepEqual(snap.cameras[0], { id: 'a', name: 'A', peerId: CAM_A });
  assert.deepEqual(shared.parseRoomMessage({ type: 'room', hostId: 'a', members: [], sharers: [] }, CODE).cameras, []);
});

test('after a handoff, cameras from the last list stay with their owners until they re-announce', () => {
  const peer = new FakePeer();
  const snaps = [];
  const prev = { hostId: 'old', members: [], sharers: [], cameras: [{ id: 'beto', peerId: CAM_A, name: 'Beto' }] };
  new shared.RoomHost(peer, CODE, 'caio', { onChange: (s) => snaps.push(s), prev });
  const join = (id) => { const c = new FakeConn(id, { name: id, protocol: shared.PROTOCOL }); peer.emit('connection', c); c.emit('open'); return c; };
  join('caio').emit('data', { type: 'camera', peerId: CAM_A }); // someone else grabbing Beto's camera id
  assert.deepEqual(snaps.at(-1).cameras, []);
  join('beto').emit('data', { type: 'camera', peerId: CAM_A });
  assert.deepEqual(snaps.at(-1).cameras, [{ id: 'beto', name: 'beto', peerId: CAM_A }]);
});

test('a video-only camera stream: viewers get called, and replaceStream swaps the video without breaking', async () => {
  const peer = new FakePeer();
  const video = fakeTrack('video');
  const b = new Broadcaster(peer, { getTracks: () => [video] });
  const conn = new FakeConn('v1', { name: 'Ana' });
  peer.emit('connection', conn);
  conn.emit('open');
  const next = fakeTrack('video');
  await b.replaceStream({ getTracks: () => [next] });
  assert.equal(peer.calls[0].peerConnection.getSenders()[0].track, next);
  assert.ok(video.stopped && !next.stopped);
  // A sender whose kind the new stream lacks goes silent instead of keeping a stopped track.
  const s = fakeStream();
  const b2 = new Broadcaster(new FakePeer(), s);
  const c2 = new FakeConn('v2', {});
  b2.peer.emit('connection', c2);
  c2.emit('open');
  await b2.replaceStream({ getTracks: () => [next] });
  assert.deepEqual(b2.peer.calls[0].peerConnection.getSenders().map((x) => x.track), [next, null]);
});

test('describeCodeProblem says what is wrong with a pasted code', () => {
  assert.equal(describeCodeProblem('K7MQ-2XPA-9D'), null);
  assert.equal(describeCodeProblem(peerIdFor('k7mq2xpa9d')), null); // optional telao prefix
  assert.deepEqual(describeCodeProblem('telaok7mq2xpa9dx'), { kind: 'long', n: 1 }); // prefix cut even when the rest is one too long
  assert.deepEqual(describeCodeProblem('k7mq-2xpa'), { kind: 'short', n: 2 });
  assert.deepEqual(describeCodeProblem('k7mq2xpa9dxyz'), { kind: 'long', n: 3 });
  assert.deepEqual(describeCodeProblem('k7mq2xpa91'), { kind: 'chars', bad: ['1'] }); // right length, '1' is not used
  assert.deepEqual(describeCodeProblem('k7mq 2xpo 9d'), { kind: 'chars', bad: ['o'] });
  assert.deepEqual(describeCodeProblem('OOk1-i0'), { kind: 'chars', bad: ['o', '1', 'i', '0'] }); // once each, in order of appearance
  assert.deepEqual(describeCodeProblem('k7mq2o'), { kind: 'chars', bad: ['o'] }); // also too short, but the character comes first
  assert.deepEqual(describeCodeProblem('  - '), { kind: 'empty', n: CODE_LEN });
  assert.deepEqual(describeCodeProblem(undefined), { kind: 'empty', n: CODE_LEN });
  // Agrees with normalizeRoomCode: a problem exactly when normalization refuses.
  for (const x of ['k7mq2xpa9d', 'k7mq2xpa9', 'k7mq2xpa9o', 'telaok7mq2xpa9d', '']) assert.equal(describeCodeProblem(x) === null, normalizeRoomCode(x) !== null);
});

test('extractRoomCode finds a code inside pasted text', () => {
  assert.equal(extractRoomCode('Entra aí: k7mq-2xpa-9d'), 'k7mq2xpa9d');
  assert.equal(extractRoomCode('Telão-k7mq2xpa9d'), 'k7mq2xpa9d'); // with the tilde
  assert.equal(normalizeRoomCode('telao-K7MQ 2XPA 9D'), 'k7mq2xpa9d'); // spaces: the whole-text path
  assert.equal(extractRoomCode('Vem para sala de novo: k7mq-2xpa-9d'), 'k7mq2xpa9d'); // not "parasalade"
  assert.equal(extractRoomCode('casa bela tu'), null);
  assert.equal(extractRoomCode('https://x.com/abcdefghjk'), null);
  assert.equal(extractRoomCode('hash 3f9a8b7c6d'), null);
  assert.equal(extractRoomCode('aguardavam'), 'aguardavam'); // the whole text is the candidate
  assert.equal(extractRoomCode('eu aguardavam ok'), null);
  assert.equal(normalizeRoomCode('k7mq.2xpa.9d'), 'k7mq2xpa9d');
  assert.equal(extractRoomCode(peerIdFor('k7mq2xpa9d')), 'k7mq2xpa9d');
  assert.equal(extractRoomCode('vem pra sala k7mq2xpa9d, valeu!'), 'k7mq2xpa9d');
  assert.equal(extractRoomCode('k7mq-2xpa-9dx'), null); // glued to another letter: not a code
  assert.equal(extractRoomCode('k7mq-2xpo-9d'), null); // 'o' is not in the alphabet
  assert.equal(extractRoomCode('Entra aí na sala'), null);
  assert.equal(extractRoomCode(''), null);
  assert.equal(extractRoomCode(undefined), null);
});

test('extractRoomCode never breaks a valid code, however it is written', () => {
  for (let i = 0; i < 300; i++) {
    const code = createRoomCode();
    const g = [code.slice(0, 4), code.slice(4, 8), code.slice(8)];
    for (const text of [code, g.join('-'), code.toUpperCase(), `telao${code}`, `Telão-${g.join('-')}`, `Oi! Entra aí: ${g.join('-')}.`]) {
      assert.equal(extractRoomCode(text), code, text);
      assert.equal(normalizeRoomCode(text), code, text);
      assert.equal(describeCodeProblem(text), null, text);
    }
    assert.equal(normalizeRoomCode(g.join(' ')), code);
  }
});

test('normalizeRoomCode and describeCodeProblem use the extraction, and keep the old behaviour otherwise', () => {
  assert.equal(normalizeRoomCode('Entra aí: k7mq-2xpa-9d'), 'k7mq2xpa9d');
  assert.equal(describeCodeProblem('Entra aí: k7mq-2xpa-9d'), null);
  assert.equal(normalizeRoomCode('k7mq2xpa9o'), null);
});

test('link summary: good link, unstable link, relay, and estimated freezes', () => {
  const { linkSample, pushLinkSample, summarizeLink, linkReport, JITTER_BUFFER_MS } = require('../src/shared');
  assert.equal(JITTER_BUFFER_MS, 120);
  const mk = (t, o = {}, cand = 'host') => {
    const m = new Map([
      ['v', { type: 'inbound-rtp', kind: 'video', timestamp: t, framesPerSecond: 58, frameWidth: 1920, frameHeight: 1080, freezeCount: 0, totalFreezesDuration: 0, packetsLost: 0, packetsReceived: t / 10, jitter: 0.004, jitterBufferDelay: t / 5000, jitterBufferEmittedCount: t / 10, ...o }],
      ['t', { type: 'transport', selectedCandidatePairId: 'p' }],
      ['p', { type: 'candidate-pair', currentRoundTripTime: 0.03, localCandidateId: 'l', remoteCandidateId: 'r' }],
      ['l', { type: 'local-candidate', candidateType: 'host' }],
      ['r', { type: 'remote-candidate', candidateType: cand }],
    ]);
    return linkSample(m);
  };
  const run = (f) => {
    const hist = { all: [], first: null };
    for (let t = 0; t <= 12000; t += 2000) pushLinkSample(hist, f(t));
    return summarizeLink(hist);
  };
  assert.equal(summarizeLink({ all: [], first: null }), null);
  // Still screen: few frames, no loss, no freezes -> idle. A real stall (freezes, key frames being requested) is not.
  const still = run((t) => mk(t, { framesPerSecond: 0, freezeCount: 1 }));
  assert.equal(still.idle, true);
  assert.equal(still.line, 'Poucos quadros · 1080p · 0 fps (normal se a tela estiver parada)');
  const idleFreezes = run((t) => mk(t, { framesPerSecond: 0, freezeCount: t / 6000 }));
  assert.match(idleFreezes.line, /^Poucos quadros · 1080p · 0 fps · 2 travadas no último minuto \(normal/);
  const stuck = run((t) => mk(t, { framesPerSecond: 0, freezeCount: t / 6000, pliCount: t / 4000 }));
  assert.equal(stuck.idle, false);
  assert.match(stuck.line, /^Instável · 2 travadas no último minuto/);
  // Jitter: audio over the window decides; without audio, video jitter needs some loss too.
  const withAudio = (aj) => (t) => { const m = mk(t); const a = linkSample(new Map([['a', { type: 'inbound-rtp', kind: 'audio', timestamp: t, jitter: aj }]])); return { ...m, audioJitterMs: a.audioJitterMs }; };
  assert.equal(run(withAudio(0.05)).reasons[0], 'A internet entre vocês está oscilando');
  assert.deepEqual(run(withAudio(0.005)).reasons, []);
  assert.deepEqual(run((t) => mk(t, { jitter: 0.05 })).reasons, []); // video jitter alone, no loss
  assert.deepEqual(run((t) => mk(t, { jitter: 0.05, packetsLost: t / 800 })).reasons, ['A internet entre vocês está oscilando']); // ~1.2% loss
  // A counter going backwards restarts the history.
  const h = { all: [], first: null };
  pushLinkSample(h, mk(2000));
  pushLinkSample(h, mk(4000));
  pushLinkSample(h, mk(6000, { packetsReceived: 1 }));
  assert.equal(h.all.length, 1);
  assert.equal(h.first, h.all[0]);
  const good = run((t) => mk(t));
  assert.equal(good.line, 'Boa · 1080p · 58 fps · 0 travadas na sessão');
  assert.deepEqual(good.reasons, []);
  assert.equal(good.rttMs, 30);
  assert.equal(Math.round(good.bufferSessionMs), 2);
  const bad = run((t) => mk(t, { freezeCount: t / 4000, packetsLost: t / 400, jitter: 0.05 }));
  assert.match(bad.line, /^Instável · 3 travadas no último minuto · perda /);
  assert.deepEqual(bad.reasons, ['A internet entre vocês está oscilando']);
  const slow = run((t) => mk(t, { framesPerSecond: 8 }, 'relay'));
  assert.deepEqual(slow.reasons, ['Quem compartilha está enviando poucos quadros (veja o Desempenho dele)', 'Conexão passando por um servidor intermediário']);
  const est = run((t) => mk(t, { freezeCount: undefined, framesDropped: t / 2000 }));
  assert.equal(est.estimated, true);
  assert.equal(est.freezesSession, 6);
  assert.match(linkReport(est), /estimadas/);
});
