import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addGift,
  addPlayer,
  createGame,
  drawOrder,
  finishBeat,
  guessGiver,
  hostSkip,
  hostView,
  joinPlayer,
  openLobby,
  pickGift,
  publicView,
  removePlayer,
  setGiver,
} from './game.js';

function readyGame() {
  const game = createGame();
  const alex = addPlayer(game, 'Alex');
  const sam = addPlayer(game, 'Sam');
  const ids = game.players.map((player) => player.id);
  const photos = ['/uploads/a.jpg', '/uploads/b.jpg', '/uploads/c.jpg'];
  const giftIds = photos.map((photoUrl, index) => {
    const added = addGift(game, { photoUrl, giverId: ids[index] });
    assert.equal(added.ok, true);
    return added.giftId;
  });
  return { game, alexId: alex.playerId, samId: sam.playerId, giftIds };
}

function joinAll(game) {
  const tokens = {};
  for (const player of game.players) {
    const joined = joinPlayer(game, player.id);
    assert.equal(joined.ok, true, joined.error);
    tokens[player.id] = joined.token;
  }
  return tokens;
}

test('lobby stays closed until each player gives one gift', () => {
  const game = createGame();
  addPlayer(game, 'Alex');
  const blocked = openLobby(game);
  assert.equal(blocked.ok, false);
  const { game: ready } = readyGame();
  assert.equal(openLobby(ready).ok, true);
  assert.equal(ready.phase, 'lobby');
});

test('each giver is unique before the room opens', () => {
  const { game, giftIds } = readyGame();
  const tyler = game.players.find((player) => player.isHost);
  assert.equal(setGiver(game, giftIds[1], tyler.id).ok, true);
  const blocked = openLobby(game);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /exactly one gift/);
});

test('Tyler cannot be removed and a taken name cannot be claimed twice', () => {
  const { game } = readyGame();
  const tyler = game.players.find((player) => player.isHost);
  assert.equal(removePlayer(game, tyler.id).ok, false);
  assert.equal(openLobby(game).ok, true);
  const first = joinPlayer(game, tyler.id);
  assert.equal(first.ok, true);
  const second = joinPlayer(game, tyler.id);
  assert.equal(second.ok, false);
});

test('draw order waits for every join, then play hides givers', () => {
  const { game, alexId, giftIds } = readyGame();
  openLobby(game);
  const tyler = game.players.find((player) => player.isHost);
  const early = drawOrder(game);
  assert.equal(early.ok, false);
  const tokens = joinAll(game);
  assert.equal(drawOrder(game).ok, true);
  assert.equal(game.phase, 'play');
  assert.equal(game.order.length, 3);
  assert.equal(drawOrder(game).ok, false);

  const currentId = game.order[0];
  const picked = pickGift(game, tokens[currentId], giftIds[0]);
  assert.equal(picked.ok, true);
  const view = publicView(game);
  const opened = view.gifts.find((gift) => gift.id === giftIds[0]);
  assert.equal(opened.photoUrl, '/uploads/a.jpg');
  assert.equal('giverName' in opened, false);
  assert.equal('giverId' in opened, false);
  assert.equal(JSON.stringify(view).includes('giver'), false);
  const hostGift = hostView(game).gifts.find((gift) => gift.id === giftIds[0]);
  assert.equal(hostGift.giverId, game.gifts[0].giverId);
  assert.ok(hostGift.giverName);
  assert.equal(alexId, game.players.find((player) => player.name === 'Alex').id);
});

test('a player guess is right or wrong without the giver in the public result', () => {
  const { game } = readyGame();
  openLobby(game);
  const tokens = joinAll(game);
  drawOrder(game);
  const guesser = game.players.find((player) => player.id === game.order[0] && !player.isHost);
  if (!guesser) {
    finishToGuesser(game, tokens);
  }
  const current = game.players.find((player) => player.id === game.order[game.turnIndex]);
  assert.equal(current.isHost, false);
  const gift = game.gifts.find((item) => !item.opened);
  pickGift(game, tokens[current.id], gift.id);
  const wrongId = game.players.find((player) => player.id !== gift.giverId).id;
  const missed = guessGiver(game, tokens[current.id], wrongId);
  assert.equal(missed.outcome, 'wrong');
  const marked = publicView(game);
  assert.equal(marked.lastResult.outcome, 'wrong');
  assert.equal(marked.lastResult.guessedPlayerId, wrongId);
  assert.equal(
    marked.lastResult.guessedName,
    game.players.find((player) => player.id === wrongId).name,
  );
  assert.equal(hostView(game).lastResult.guessedPlayerId, wrongId);
  assert.equal(marked.gifts.find((item) => item.id === gift.id).giverName, undefined);
  assert.equal(finishBeat(game).ok, true);
});

test('Tyler picks a gift and skips the guess, then the full match appears at the end', () => {
  const { game } = readyGame();
  openLobby(game);
  const tokens = joinAll(game);
  drawOrder(game);
  const steps = game.order.length;
  for (let turn = 0; turn < steps; turn += 1) {
    const player = game.players.find((item) => item.id === game.order[game.turnIndex]);
    const gift = game.gifts.find((item) => !item.opened);
    const picked = pickGift(game, tokens[player.id], gift.id);
    assert.equal(picked.ok, true, picked.error);
    if (player.isHost) {
      assert.equal(picked.beat, 'skip');
      assert.equal(publicView(game).lastResult.outcome, 'skip');
      assert.equal('giverName' in publicView(game).gifts.find((item) => item.id === gift.id), false);
    } else {
      const guessed = guessGiver(game, tokens[player.id], gift.giverId);
      assert.equal(guessed.outcome, 'right');
    }
    const advanced = finishBeat(game);
    assert.equal(advanced.ok, true);
  }
  assert.equal(game.phase, 'results');
  const view = publicView(game);
  assert.equal(view.gifts.every((gift) => gift.giverName), true);
  const tyler = view.scoreboard.find((row) => row.isHost);
  assert.equal(tyler.score, null);
  const others = view.scoreboard.filter((row) => !row.isHost);
  assert.ok(others.every((row) => row.score === 1));
});

test('another phone cannot pick or guess on someone else\'s turn', () => {
  const { game } = readyGame();
  openLobby(game);
  const tokens = joinAll(game);
  drawOrder(game);
  const current = game.order[game.turnIndex];
  const other = game.order.find((id) => id !== current);
  const gift = game.gifts.find((item) => !item.opened);
  assert.equal(pickGift(game, tokens[other], gift.id).ok, false);
  pickGift(game, tokens[current], gift.id);
  if (game.beat === 'guess') {
    assert.equal(guessGiver(game, tokens[other], other).ok, false);
  }
});

test('host skip on a guess scores no point and still reaches the match', () => {
  const { game } = readyGame();
  openLobby(game);
  const tokens = joinAll(game);
  drawOrder(game);
  while (game.phase === 'play') {
    const player = game.players.find((item) => item.id === game.order[game.turnIndex]);
    if (game.beat === 'pick') {
      const gift = game.gifts.find((item) => !item.opened);
      pickGift(game, tokens[player.id], gift.id);
    }
    if (player.isHost) {
      assert.equal(game.beat, 'skip');
    } else {
      assert.equal(hostSkip(game).ok, true);
      assert.equal(game.lastResult.outcome, 'none');
    }
    finishBeat(game);
  }
  const view = publicView(game);
  assert.equal(view.phase, 'results');
  assert.ok(view.gifts.every((gift) => gift.giverName));
  assert.ok(view.scoreboard.filter((row) => !row.isHost).every((row) => row.score === 0));
});

function finishToGuesser(game, tokens) {
  const player = game.players.find((item) => item.id === game.order[game.turnIndex]);
  const gift = game.gifts.find((item) => !item.opened);
  pickGift(game, tokens[player.id], gift.id);
  finishBeat(game);
}
