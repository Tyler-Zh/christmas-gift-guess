import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const port = 3099;
const base = `http://127.0.0.1:${port}`;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('phones stay in sync and givers stay hidden until the end', { timeout: 20000 }, async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), CLIENT_PORT: '5173', GIFT_POOL: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    logs += chunk.toString();
  });
  try {
    await waitFor(`${base}/api/health`);
    const keyResponse = await fetch(`${base}/api/host-key`);
    assert.equal(keyResponse.status, 200);
    const { hostKey } = await keyResponse.json();
    const host = await connect({ hostKey });
    const alex = await host.emit('host:addPlayer', { name: 'Alex' });
    const sam = await host.emit('host:addPlayer', { name: 'Sam' });
    assert.equal(alex.ok, true);
    assert.equal(sam.ok, true);
    await waitUntil(() => host.state?.players.length === 3);
    for (const player of host.state.players) {
      const body = new FormData();
      body.append('giverId', player.id);
      body.append('photo', new Blob([png], { type: 'image/png' }), `${player.id}.png`);
      const uploaded = await fetch(`${base}/api/gifts`, {
        method: 'POST',
        headers: { 'x-host-key': hostKey },
        body,
      });
      assert.equal(uploaded.status, 200, await uploaded.text());
    }
    await waitUntil(() => host.state?.gifts.length === 3);
    assert.equal((await host.emit('host:openLobby')).ok, true);
    await waitUntil(() => host.state?.phase === 'lobby');
    const phones = [];
    for (const player of host.state.players) {
      const phone = await connect({});
      const joined = await phone.emit('player:join', { playerId: player.id });
      assert.equal(joined.ok, true, joined.error);
      phone.token = joined.token;
      phone.player = player;
      phones.push(phone);
    }
    const tyler = phones.find((phone) => phone.player.isHost);
    assert.equal((await tyler.emit('player:drawOrder', { token: tyler.token })).ok, true);
    await waitUntil(() => phones.every((phone) => phone.state?.phase === 'play'));
    assert.equal(phones[0].state.phase, 'play');
    assert.equal(JSON.stringify(phones[0].state).includes('giver'), false);

    while (phones[0].state.phase === 'play') {
      const view = phones[0].state;
      const current = phones.find((phone) => phone.player.id === view.currentPlayerId);
      const gift = view.gifts.find((item) => !item.opened);
      const picked = await current.emit('player:pick', { giftId: gift.id, token: current.token });
      assert.equal(picked.ok, true, picked.error);
      await waitUntil(() => current.state.beat === 'guess' || current.state.beat === 'skip');
      if (!current.player.isHost) {
        const names = current.state.players.map((player) => player.id);
        const guessed = await current.emit('player:guess', {
          guessedPlayerId: names[0],
          token: current.token,
        });
        assert.equal(guessed.ok, true, guessed.error);
      }
      await waitForPhase(phones[0], (phase, beat) => phase === 'results' || beat === 'pick');
    }

    assert.equal(phones[0].state.phase, 'results');
    assert.ok(phones[0].state.gifts.every((gift) => gift.giverName));
    const tylerScore = phones[0].state.scoreboard.find((row) => row.isHost);
    assert.equal(tylerScore.score, null);
    for (const phone of phones) phone.socket.disconnect();
    host.socket.disconnect();
  } finally {
    child.kill();
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(resolve, 1000);
    });
    if (logs.includes('Error')) {
      // Server stack traces are still useful when the assertion above failed.
    }
  }
});

function connect(auth) {
  const socket = io(base, { auth, forceNew: true });
  const client = {
    socket,
    state: null,
    waiters: [],
    token: '',
    player: null,
  };
  socket.on('state', (state) => {
    client.state = state;
    const waiters = client.waiters.splice(0);
    for (const resolve of waiters) resolve(state);
  });
  client.emit = (event, payload) => new Promise((resolve) => {
    socket.emit(event, payload, resolve);
  });
  client.next = () => new Promise((resolve) => {
    client.waiters.push(resolve);
  });
  return new Promise((resolve, reject) => {
    socket.on('connect', () => resolve(client));
    socket.on('connect_error', reject);
  });
}

async function waitFor(url) {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The server is still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitUntil(ready) {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('Timed out waiting for the room.');
}

async function waitForPhase(client, ready) {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    if (client.state && ready(client.state.phase, client.state.beat)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out in phase ${client.state?.phase} beat ${client.state?.beat}`);
}
