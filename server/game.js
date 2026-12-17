import { randomBytes, randomUUID } from 'node:crypto';

export const HOST_NAME = 'Tyler Zhu';

const PHASES = new Set(['setup', 'lobby', 'play', 'results']);

export function createGame() {
  return {
    roomCode: 'GIFT',
    phase: 'setup',
    players: [
      {
        id: randomUUID(),
        name: HOST_NAME,
        isHost: true,
        joined: false,
        token: null,
      },
    ],
    gifts: [],
    order: [],
    turnIndex: 0,
    beat: null,
    lastResult: null,
    hostKey: randomBytes(4).toString('hex').toUpperCase(),
  };
}

export function startBlockReason(game) {
  if (game.players.length < 2) return 'Add the other players.';
  if (game.gifts.length !== game.players.length) {
    return `Add ${game.players.length} gifts, one per player. You have ${game.gifts.length}.`;
  }
  if (game.gifts.some((gift) => !gift.giverId || !gift.photoUrl)) {
    return 'Every gift needs a photo and a giver.';
  }
  const givers = new Set(game.gifts.map((gift) => gift.giverId));
  if (givers.size !== game.players.length) return 'Each player gives exactly one gift.';
  return null;
}

export function addPlayer(game, name) {
  const clean = String(name || '').trim();
  if (!editable(game)) return fail('The player list is locked.');
  if (!clean || clean.length > 40) return fail('Enter a name.');
  if (game.players.some((player) => player.name.toLowerCase() === clean.toLowerCase())) {
    return fail('That name is already on the list.');
  }
  const player = {
    id: randomUUID(),
    name: clean,
    isHost: false,
    joined: false,
    token: null,
  };
  game.players.push(player);
  return ok({ playerId: player.id });
}

export function removePlayer(game, playerId) {
  if (!editable(game)) return fail('The player list is locked.');
  const player = game.players.find((item) => item.id === playerId);
  if (!player) return fail('Player not found.');
  if (player.isHost) return fail('Tyler stays on the list.');
  game.players = game.players.filter((item) => item.id !== playerId);
  for (const gift of game.gifts) {
    if (gift.giverId === playerId) gift.giverId = null;
  }
  return ok();
}

export function addGift(game, { photoUrl, giverId }) {
  if (!editable(game)) return fail('Gifts are locked.');
  if (!photoUrl) return fail('Choose a photo.');
  if (giverId && !game.players.some((player) => player.id === giverId)) {
    return fail('Choose a giver from the player list.');
  }
  const gift = {
    id: randomUUID(),
    number: game.gifts.length + 1,
    photoUrl,
    giverId: giverId || null,
    opened: false,
    openerId: null,
    guessedPlayerId: null,
    guessResolved: false,
    outcome: null,
  };
  game.gifts.push(gift);
  renumber(game);
  return ok({ giftId: gift.id });
}

export function setGiver(game, giftId, giverId) {
  if (!editable(game)) return fail('Gifts are locked.');
  const gift = game.gifts.find((item) => item.id === giftId);
  if (!gift) return fail('Gift not found.');
  if (!game.players.some((player) => player.id === giverId)) {
    return fail('Choose a giver from the player list.');
  }
  gift.giverId = giverId;
  return ok();
}

export function removeGift(game, giftId) {
  if (!editable(game)) return fail('Gifts are locked.');
  const gift = game.gifts.find((item) => item.id === giftId);
  if (!gift) return fail('Gift not found.');
  game.gifts = game.gifts.filter((item) => item.id !== giftId);
  renumber(game);
  return ok({ photoUrl: gift.photoUrl });
}

export function openLobby(game) {
  if (game.phase !== 'setup' && game.phase !== 'lobby') return fail('The room is already in play.');
  const reason = startBlockReason(game);
  if (reason) return fail(reason);
  game.phase = 'lobby';
  return ok();
}

export function joinPlayer(game, playerId) {
  if (game.phase === 'setup') return fail('The room is not open yet.');
  if (!PHASES.has(game.phase)) return fail('The room is not open yet.');
  const player = game.players.find((item) => item.id === playerId);
  if (!player) return fail('That name is not in this game.');
  if (player.token) return fail('That name is already on another phone. Tyler can unlock it.');
  player.token = randomUUID();
  player.joined = true;
  return ok({ token: player.token, playerId: player.id });
}

export function unlockPlayer(game, playerId) {
  const player = game.players.find((item) => item.id === playerId);
  if (!player) return fail('Player not found.');
  player.token = null;
  return ok();
}

export function drawOrder(game) {
  if (game.phase === 'play' && game.gifts.some((gift) => gift.opened)) {
    return fail('The order is locked after the first gift is opened.');
  }
  if (game.phase !== 'lobby') return fail('Draw the order from the lobby.');
  const reason = startBlockReason(game);
  if (reason) return fail(reason);
  const missing = game.players.filter((player) => !player.joined).map((player) => player.name);
  if (missing.length) return fail(`Still waiting for ${missing.join(', ')}.`);
  game.order = shuffle(game.players.map((player) => player.id));
  game.turnIndex = 0;
  game.beat = 'pick';
  game.lastResult = null;
  game.phase = 'play';
  return ok();
}

export function pickGift(game, token, giftId) {
  const player = playerByToken(game, token);
  if (!player) return fail('Join again from the name list.');
  if (game.phase !== 'play' || game.beat !== 'pick') return fail('Wait for your turn to pick.');
  if (player.id !== currentPlayerId(game)) return fail('It is not your turn.');
  const gift = game.gifts.find((item) => item.id === giftId);
  if (!gift) return fail('That number is not in the game.');
  if (gift.opened) return fail('That gift is already open.');
  gift.opened = true;
  gift.openerId = player.id;
  if (player.isHost) {
    gift.guessResolved = true;
    gift.outcome = 'skip';
    game.beat = 'skip';
    game.lastResult = { outcome: 'skip', playerId: player.id, guessedPlayerId: null };
    return ok({ beat: 'skip' });
  }
  game.beat = 'guess';
  game.lastResult = null;
  return ok({ beat: 'guess' });
}

export function guessGiver(game, token, guessedPlayerId) {
  const player = playerByToken(game, token);
  if (!player) return fail('Join again from the name list.');
  if (game.phase !== 'play' || game.beat !== 'guess') return fail('Wait for your turn to guess.');
  if (player.id !== currentPlayerId(game)) return fail('It is not your turn.');
  if (player.isHost) return fail('The host skips the guess.');
  if (!game.players.some((item) => item.id === guessedPlayerId)) return fail('Pick a name from the list.');
  const gift = openGiftFor(game, player.id);
  if (!gift) return fail('Open a gift first.');
  const correct = gift.giverId === guessedPlayerId;
  gift.guessedPlayerId = guessedPlayerId;
  gift.guessResolved = true;
  gift.outcome = correct ? 'right' : 'wrong';
  game.beat = 'mark';
  game.lastResult = {
    outcome: gift.outcome,
    playerId: player.id,
    guessedPlayerId,
  };
  return ok({ beat: 'mark', outcome: gift.outcome });
}

export function hostSkip(game) {
  if (game.phase !== 'play') return fail('The game has not started.');
  const playerId = currentPlayerId(game);
  if (!playerId) return fail('Nobody is up.');
  if (game.beat === 'mark' || game.beat === 'skip') return ok({ beat: game.beat, advance: true });
  if (game.beat === 'guess') {
    const gift = openGiftFor(game, playerId);
    if (gift) {
      gift.guessResolved = true;
      gift.outcome = 'none';
      gift.guessedPlayerId = null;
    }
    game.beat = 'mark';
    game.lastResult = { outcome: 'none', playerId, guessedPlayerId: null };
    return ok({ beat: 'mark' });
  }
  if (game.beat === 'pick') {
    game.beat = 'mark';
    game.lastResult = { outcome: 'none', playerId, guessedPlayerId: null };
    return ok({ beat: 'mark' });
  }
  return fail('Nothing to skip.');
}

export function finishBeat(game) {
  if (game.phase !== 'play') return fail('The game has not started.');
  if (game.beat !== 'mark' && game.beat !== 'skip') return fail('Nothing to advance.');
  game.lastResult = null;
  if (game.turnIndex + 1 >= game.order.length) {
    game.phase = 'results';
    game.beat = null;
    return ok({ phase: 'results' });
  }
  game.turnIndex += 1;
  game.beat = 'pick';
  return ok({ phase: 'play', beat: 'pick' });
}

export function publicView(game) {
  return viewState(game, false);
}

export function hostView(game) {
  return viewState(game, true);
}

export function nameOf(game, playerId) {
  return game.players.find((player) => player.id === playerId)?.name || null;
}

function viewState(game, asHost) {
  const showGivers = asHost || game.phase === 'results';
  return {
    roomCode: game.roomCode,
    phase: game.phase,
    asHost,
    beat: game.beat,
    turnIndex: game.turnIndex,
    currentPlayerId: game.phase === 'play' ? currentPlayerId(game) : null,
    order: game.order.map((playerId) => ({
      playerId,
      name: nameOf(game, playerId),
    })),
    players: game.players.map((player) => ({
      id: player.id,
      name: player.name,
      isHost: player.isHost,
      joined: player.joined,
      locked: Boolean(player.token),
    })),
    gifts: game.gifts
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((gift) => giftView(game, gift, showGivers, asHost)),
    lastResult: presentLastResult(game, showGivers),
    scoreboard: scoreRows(game),
    startBlock: game.phase === 'setup' || game.phase === 'lobby' ? startBlockReason(game) : null,
    missing: game.players.filter((player) => !player.joined).map((player) => player.name),
  };
}

function presentLastResult(game, showGuess) {
  if (!game.lastResult) return null;
  const result = {
    outcome: game.lastResult.outcome,
    playerId: game.lastResult.playerId,
    playerName: nameOf(game, game.lastResult.playerId),
  };
  if (showGuess) {
    result.guessedPlayerId = game.lastResult.guessedPlayerId;
    result.guessedName = game.lastResult.guessedPlayerId
      ? nameOf(game, game.lastResult.guessedPlayerId)
      : null;
  }
  return result;
}

function giftView(game, gift, showGivers, asHost) {
  const view = {
    id: gift.id,
    number: gift.number,
    opened: gift.opened,
    photoUrl: gift.opened || asHost ? gift.photoUrl : null,
    openerId: gift.opened ? gift.openerId : null,
    openerName: gift.opened ? nameOf(game, gift.openerId) : null,
    outcome: gift.outcome,
  };
  if (showGivers) {
    view.giverId = gift.giverId;
    view.giverName = nameOf(game, gift.giverId);
    view.guessedPlayerId = gift.guessResolved ? gift.guessedPlayerId : null;
    view.guessedName =
      gift.guessResolved && gift.guessedPlayerId ? nameOf(game, gift.guessedPlayerId) : null;
  }
  return view;
}

function scoreRows(game) {
  const rows = game.players.map((player) => {
    if (player.isHost) {
      return { playerId: player.id, name: player.name, isHost: true, score: null };
    }
    const score = game.gifts.filter(
      (gift) => gift.openerId === player.id && gift.outcome === 'right',
    ).length;
    return { playerId: player.id, name: player.name, isHost: false, score };
  });
  rows.sort((a, b) => {
    if (a.isHost !== b.isHost) return a.isHost ? 1 : -1;
    return b.score - a.score;
  });
  return rows;
}

function editable(game) {
  return game.phase === 'setup' || game.phase === 'lobby';
}

function currentPlayerId(game) {
  return game.order[game.turnIndex] || null;
}

function playerByToken(game, token) {
  if (!token) return null;
  return game.players.find((player) => player.token === token) || null;
}

function openGiftFor(game, playerId) {
  return game.gifts.find((gift) => gift.openerId === playerId && !gift.guessResolved) || null;
}

function renumber(game) {
  game.gifts.forEach((gift, index) => {
    gift.number = index + 1;
  });
}

function shuffle(ids) {
  const copy = [...ids];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function ok(extra = {}) {
  return { ok: true, ...extra };
}

function fail(error) {
  return { ok: false, error };
}
