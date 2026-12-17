import { copyFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { addGift, addPlayer, openLobby } from './game.js';

const PHOTO = /\.(jpe?g|png|webp|gif)$/i;

export function loadPool(game, poolDir, uploadDir, storeName) {
  let names;
  try {
    names = readdirSync(poolDir).filter((name) => PHOTO.test(name));
  } catch {
    return { ok: false, error: 'Gift folder not found.' };
  }
  if (!names.length) return { ok: false, error: 'No gift photos in the folder.' };
  for (const name of shuffle(names)) {
    const giverName = path.basename(name, path.extname(name)).trim();
    let player = game.players.find((item) => item.name.toLowerCase() === giverName.toLowerCase());
    if (!player) {
      const added = addPlayer(game, giverName);
      if (!added.ok) return added;
      player = game.players.find((item) => item.id === added.playerId);
    }
    const stored = storeName(path.extname(name).toLowerCase() || '.jpg');
    copyFileSync(path.join(poolDir, name), path.join(uploadDir, stored));
    const gift = addGift(game, { photoUrl: `/uploads/${stored}`, giverId: player.id });
    if (!gift.ok) return gift;
  }
  return openLobby(game);
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}
