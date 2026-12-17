import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createGame, publicView } from './game.js';
import { loadPool } from './seed.js';

test('a photo filename is the giver, and the lobby hides that match', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'gift-pool-'));
  const pool = path.join(root, 'pool');
  const uploads = path.join(root, 'uploads');
  mkdirSync(pool);
  mkdirSync(uploads);
  writeFileSync(path.join(pool, 'Tyler Zhu.jpg'), 'tyler-photo');
  writeFileSync(path.join(pool, 'Alex.jpg'), 'alex-photo');
  const game = createGame();
  let n = 0;
  const loaded = loadPool(game, pool, uploads, (ext) => `${n += 1}${ext}`);
  assert.equal(loaded.ok, true, loaded.error);
  assert.equal(game.phase, 'lobby');
  assert.deepEqual(
    game.players.map((player) => player.name).sort(),
    ['Alex', 'Tyler Zhu'],
  );
  const view = publicView(game);
  assert.equal(view.gifts.every((gift) => !('giverName' in gift)), true);
  const hostGivers = game.gifts.map((gift) => game.players.find((player) => player.id === gift.giverId).name);
  assert.deepEqual(hostGivers.sort(), ['Alex', 'Tyler Zhu']);
  const tylerGift = game.gifts.find((gift) => gift.giverId === game.players.find((player) => player.isHost).id);
  assert.equal(readFileSync(path.join(uploads, path.basename(tylerGift.photoUrl)), 'utf8'), 'tyler-photo');
  rmSync(root, { recursive: true, force: true });
});
