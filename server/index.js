import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { Server } from 'socket.io';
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
  removeGift,
  removePlayer,
  setGiver,
  unlockPlayer,
} from './game.js';
import { loadPool } from './seed.js';

const PORT = Number(process.env.PORT || 3001);
const CLIENT_PORT = Number(process.env.CLIENT_PORT || 5173);
const here = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(here, 'uploads');
mkdirSync(uploadDir, { recursive: true });

const game = createGame();
if (process.env.HOST_KEY) game.hostKey = process.env.HOST_KEY.trim().toUpperCase();
const poolDir = resolvePoolDir();
if (poolDir) {
  const seeded = loadPool(game, poolDir, uploadDir, (ext) => `${randomUUID()}${ext}`);
  if (seeded.ok) console.log(`Loaded ${game.players.length} gifts. The room is open.`);
  else if (seeded.error !== 'Gift folder not found.') console.error(seeded.error);
}
const app = express();
const server = createServer(app);
const io = new Server(server, { cors: { origin: true } });

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|png|gif|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Use a JPG, PNG, GIF, or WebP photo.'));
  },
});

app.use('/uploads', express.static(uploadDir));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, roomCode: game.roomCode });
});

app.get('/api/host-key', (req, res) => {
  if (!isLocal(req)) {
    res.status(403).json({ error: 'Enter the host key from the computer running the game.' });
    return;
  }
  res.json({ hostKey: game.hostKey });
});

app.post('/api/gifts', (req, res) => {
  if (!authorizedHost(req)) {
    res.status(401).json({ error: 'Host key required.' });
    return;
  }
  upload.single('photo')(req, res, (error) => {
    if (error) {
      res.status(400).json({ error: error.message || 'Upload failed.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Choose a photo.' });
      return;
    }
    const result = addGift(game, {
      photoUrl: `/uploads/${req.file.filename}`,
      giverId: req.body.giverId || null,
    });
    if (!result.ok) {
      unlinkQuiet(req.file.filename);
      res.status(400).json(result);
      return;
    }
    push();
    res.json(result);
  });
});

let beatTimer = null;

function armBeat() {
  clearBeat();
  beatTimer = setTimeout(() => {
    beatTimer = null;
    const result = finishBeat(game);
    if (result.ok) push();
  }, 2400);
}

function clearBeat() {
  if (beatTimer) clearTimeout(beatTimer);
  beatTimer = null;
}

function push() {
  for (const socket of io.sockets.sockets.values()) {
    socket.emit('state', present(socket));
  }
}

function present(socket) {
  const view = socket.data.isHost ? hostView(game) : publicView(game);
  if (socket.data.isHost) view.joinUrls = publicJoinUrls();
  return view;
}

io.on('connection', (socket) => {
  const auth = socket.handshake.auth || {};
  if (auth.hostKey && auth.hostKey === game.hostKey) socket.data.isHost = true;
  attachToken(socket, auth.token);
  socket.emit('state', present(socket));

  socket.on('host:auth', ({ hostKey } = {}, ack) => {
    if (hostKey !== game.hostKey) return reply(ack, { ok: false, error: 'Wrong host key.' });
    socket.data.isHost = true;
    reply(ack, { ok: true });
    socket.emit('state', present(socket));
  });

  socket.on('player:resume', ({ token } = {}, ack) => {
    const player = attachToken(socket, token || socket.data.token);
    if (!player) return reply(ack, { ok: false, error: 'Join again from the name list.' });
    reply(ack, { ok: true, playerId: player.id, name: player.name });
    socket.emit('state', present(socket));
  });

  onAction(socket, 'host:addPlayer', (payload) => addPlayer(game, payload.name));
  onAction(socket, 'host:removePlayer', (payload) => removePlayer(game, payload.playerId));
  onAction(socket, 'host:setGiver', (payload) => setGiver(game, payload.giftId, payload.giverId));
  onAction(socket, 'host:removeGift', (payload) => {
    const result = removeGift(game, payload.giftId);
    if (result.ok && result.photoUrl) unlinkQuiet(path.basename(result.photoUrl));
    return result;
  });
  onAction(socket, 'host:openLobby', () => openLobby(game));
  onAction(socket, 'host:unlock', (payload) => unlockPlayer(game, payload.playerId));
  onAction(socket, 'host:drawOrder', () => drawOrder(game));
  socket.on('player:drawOrder', ({ token } = {}, ack) => {
    const player = game.players.find((item) => item.token && item.token === (token || socket.data.token));
    if (!player?.isHost) return reply(ack, { ok: false, error: 'Tyler draws the order.' });
    const result = drawOrder(game);
    reply(ack, result);
    if (result.ok) push();
  });
  onAction(socket, 'host:skipTurn', () => {
    const result = hostSkip(game);
    if (!result.ok) return result;
    if (result.advance) {
      clearBeat();
      return finishBeat(game);
    }
    armBeat();
    return result;
  });

  socket.on('player:join', ({ playerId } = {}, ack) => {
    const result = joinPlayer(game, playerId);
    if (result.ok) attachToken(socket, result.token);
    reply(ack, result);
    if (result.ok) push();
  });

  socket.on('player:pick', ({ giftId, token } = {}, ack) => {
    const result = pickGift(game, token || socket.data.token, giftId);
    reply(ack, result);
    if (!result.ok) return;
    if (result.beat === 'skip') armBeat();
    push();
  });

  socket.on('player:guess', ({ guessedPlayerId, token } = {}, ack) => {
    const result = guessGiver(game, token || socket.data.token, guessedPlayerId);
    reply(ack, result);
    if (!result.ok) return;
    armBeat();
    push();
  });
});

const clientDir = path.resolve(here, '../client/dist');
if (existsSync(path.join(clientDir, 'index.html'))) {
  app.use(express.static(clientDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDir, 'index.html'), (error) => {
      if (error) next(error);
    });
  });
}

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other Gift Guess window, then start again.`);
    process.exit(1);
  }
  throw error;
});

server.listen(PORT, () => {
  const links = publicJoinUrls();
  console.log('');
  console.log('Blind Christmas Gift Guess');
  console.log(`Host key: ${game.hostKey}`);
  if (links.length) console.log(`Open: ${links.map((link) => `${link}/host`).join('  ')}`);
  else console.log(`On this computer: http://localhost:${CLIENT_PORT}/host`);
  if (links.length) console.log(`Phones join at: ${links.join('  ')}`);
  else console.log(`Phones join at: http://<this-computer-ip>:${CLIENT_PORT}`);
  console.log('');
});

function resolvePoolDir() {
  if (process.env.GIFT_POOL === '0') return null;
  if (process.env.GIFT_POOL) return process.env.GIFT_POOL;
  const bundled = path.resolve(here, '../pool');
  if (existsSync(bundled)) return bundled;
  return path.resolve(here, '../../Gift exchange');
}

function publicJoinUrls() {
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return [`https://${process.env.RAILWAY_PUBLIC_DOMAIN}`];
  if (process.env.RENDER_EXTERNAL_URL) return [process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '')];
  if (process.env.PUBLIC_URL) return [process.env.PUBLIC_URL.replace(/\/$/, '')];
  if (existsSync(path.join(clientDir, 'index.html'))) return [];
  return joinUrls();
}

function onAction(socket, event, handler) {
  socket.on(event, (payload = {}, ack) => {
    if (!socket.data.isHost) return reply(ack, { ok: false, error: 'Host only.' });
    const result = handler(payload);
    reply(ack, result);
    if (result.ok) push();
  });
}

function attachToken(socket, token) {
  if (!token) return null;
  const player = game.players.find((item) => item.token === token);
  if (!player) return null;
  socket.data.token = token;
  socket.data.playerId = player.id;
  return player;
}

function reply(ack, result) {
  if (typeof ack === 'function') ack(result);
}

function authorizedHost(req) {
  return req.get('x-host-key') === game.hostKey;
}

function isLocal(req) {
  const ip = req.socket.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function joinUrls() {
  const urls = [];
  let interfaces = {};
  try {
    interfaces = os.networkInterfaces() || {};
  } catch {
    return urls;
  }
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      const v4 = entry.family === 'IPv4' || entry.family === 4;
      if (v4 && !entry.internal) urls.push(`http://${entry.address}:${CLIENT_PORT}`);
    }
  }
  return urls;
}

function unlinkQuiet(filename) {
  if (!filename) return;
  try {
    unlinkSync(path.join(uploadDir, path.basename(filename)));
  } catch {
    // The photo is already gone.
  }
}
