import { useEffect, useState } from 'react';
import { Banner, MatchList, Scoreboard } from './bits.jsx';
import { useChannel } from './useChannel.js';

const TOKEN_KEY = 'cgg-player-token';
const ID_KEY = 'cgg-player-id';

export default function PlayerApp() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [playerId, setPlayerId] = useState(() => localStorage.getItem(ID_KEY) || '');
  const [error, setError] = useState('');
  const [localGuess, setLocalGuess] = useState('');
  const [busy, setBusy] = useState(false);
  const { state, connected, emit } = useChannel({ token });

  useEffect(() => {
    if (!token || !connected) return undefined;
    let cancelled = false;
    emit('player:resume', { token }).then((result) => {
      if (cancelled || result.error === 'Connecting…') return;
      if (!result.ok) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(ID_KEY);
        setToken('');
        setPlayerId('');
        return;
      }
      localStorage.setItem(ID_KEY, result.playerId);
      setPlayerId(result.playerId);
    });
    return () => {
      cancelled = true;
    };
  }, [token, connected]);

  useEffect(() => {
    if (state?.beat === 'pick') {
      setLocalGuess('');
      setBusy(false);
    }
  }, [state?.beat, state?.turnIndex]);

  async function claim(id) {
    setError('');
    const result = await emit('player:join', { playerId: id });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    localStorage.setItem(TOKEN_KEY, result.token);
    localStorage.setItem(ID_KEY, result.playerId);
    setPlayerId(result.playerId);
    setToken(result.token);
  }

  async function draw() {
    setError('');
    const result = await emit('player:drawOrder', { token });
    if (!result.ok) setError(result.error);
  }

  async function pick(giftId) {
    setBusy(true);
    setError('');
    const result = await emit('player:pick', { giftId, token });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
    }
  }

  async function guess(guessedPlayerId, name) {
    setBusy(true);
    setLocalGuess(name);
    setError('');
    const result = await emit('player:guess', { guessedPlayerId, token });
    if (!result.ok) {
      setError(result.error);
      setLocalGuess('');
      setBusy(false);
    }
  }

  const me = state?.players.find((player) => player.id === playerId);
  const seated = Boolean(token && me);

  return (
    <main className="shell">
      <header className="top">
        <p className="eyebrow">Christmas exchange</p>
        <h1>Gift Guess</h1>
      </header>
      <Banner error={error} />
      {!connected && <p className="quiet">Connecting…</p>}
      {connected && !state && <p className="quiet">Loading the room…</p>}
      {state && !seated && (
        <Join state={state} onClaim={claim} />
      )}
      {state && seated && state.phase === 'lobby' && (
        <Lobby state={state} me={me} onDraw={draw} />
      )}
      {state && seated && state.phase === 'play' && (
        <Play
          state={state}
          me={me}
          busy={busy}
          localGuess={localGuess}
          onPick={pick}
          onGuess={guess}
        />
      )}
      {state && seated && state.phase === 'results' && <Results state={state} />}
      {state && seated && state.phase === 'setup' && (
        <p className="card quiet">Tyler is still setting the gifts up.</p>
      )}
    </main>
  );
}

function Join({ state, onClaim }) {
  if (state.phase === 'setup') {
    return <p className="card">The room is not open yet. Tyler is still adding gifts.</p>;
  }
  return (
    <section className="card">
      <h2>Who are you?</h2>
      <div className="name-grid">
        {state.players.map((player) => (
          <button key={player.id} type="button" className="name" onClick={() => onClaim(player.id)}>
            {player.name}
            {player.locked && <small>Joined</small>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Lobby({ state, me, onDraw }) {
  const ready = state.missing.length === 0 && !state.startBlock;
  return (
    <section className="card">
      <h2>Waiting room</h2>
      <ul className="roster">
        {state.players.map((player) => (
          <li key={player.id}>
            <span>{player.name}</span>
            <b>{player.joined ? 'In' : 'Not yet'}</b>
          </li>
        ))}
      </ul>
      {state.missing.length > 0 && (
        <p className="quiet">Still out: {state.missing.join(', ')}</p>
      )}
      {me.isHost && (
        <button type="button" className="primary" disabled={!ready} onClick={onDraw}>
          Draw order
        </button>
      )}
      {!me.isHost && <p className="quiet">Tyler draws the order once everyone is in.</p>}
      {state.startBlock && <p className="quiet">{state.startBlock}</p>}
    </section>
  );
}

function Play({ state, me, busy, localGuess, onPick, onGuess }) {
  const mine = me.id === state.currentPlayerId;
  const current = state.players.find((player) => player.id === state.currentPlayerId);
  const hero = heroGift(state);
  const showNames = mine && state.beat === 'guess' && !me.isHost;
  return (
    <>
      <ol className="order">
        {state.order.map((slot, index) => (
          <li
            key={slot.playerId}
            className={index === state.turnIndex ? 'now' : index < state.turnIndex ? 'done' : ''}
          >
            <span>{index + 1}</span>
            {slot.name}
          </li>
        ))}
      </ol>
      <p className="turn" aria-live="polite">
        {mine ? 'Your turn' : `${current?.name || 'Someone'} is up`}
        {state.beat === 'pick' && (mine ? ' — pick a number' : ' — choosing a number')}
        {state.beat === 'guess' && (mine ? ' — who is it from?' : ' — guessing')}
      </p>
      {hero?.photoUrl && (
        <figure className="hero">
          <img src={hero.photoUrl} alt={`Gift ${hero.number}`} />
          <figcaption>Gift {hero.number}</figcaption>
        </figure>
      )}
      {showNames && (
        <section className="card">
          <h2>Who is this from?</h2>
          <div className="name-grid">
            {state.players.map((player) => (
              <button
                key={player.id}
                type="button"
                className="name"
                disabled={busy}
                onClick={() => onGuess(player.id, player.name)}
              >
                {player.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {mine && me.isHost && state.beat === 'pick' && (
        <p className="card quiet">You know the givers, so this turn skips the guess.</p>
      )}
      <div className="gift-grid">
        {state.gifts.map((gift) => (
          <button
            key={gift.id}
            type="button"
            className={gift.opened ? 'present open' : 'present'}
            disabled={!mine || state.beat !== 'pick' || gift.opened || busy}
            onClick={() => onPick(gift.id)}
          >
            {gift.opened && gift.photoUrl ? (
              <img src={gift.photoUrl} alt="" />
            ) : (
              <b>{gift.number}</b>
            )}
          </button>
        ))}
      </div>
      {(state.beat === 'mark' || state.beat === 'skip') && state.lastResult && (
        <Flash result={state.lastResult} gift={hero} mine={mine} localGuess={localGuess} />
      )}
    </>
  );
}

function heroGift(state) {
  const openNow = state.gifts.find(
    (gift) => gift.openerId === state.currentPlayerId && !gift.outcome,
  );
  if (openNow) return openNow;
  if (!state.lastResult) return null;
  return state.gifts.find((gift) => gift.openerId === state.lastResult.playerId) || null;
}

function Flash({ result, gift, mine, localGuess }) {
  const title = {
    right: 'Right',
    wrong: 'Wrong',
    skip: 'Skip',
    none: 'Skipped',
  }[result.outcome] || 'Next';
  let detail = result.playerName;
  if (result.outcome === 'skip') detail = `${result.playerName} skips the guess`;
  if (result.outcome === 'none') detail = `${result.playerName}'s turn was skipped`;
  if ((result.outcome === 'right' || result.outcome === 'wrong') && mine && localGuess) {
    detail = `You guessed ${localGuess}`;
  }
  return (
    <div className={`flash ${result.outcome || 'none'}`} role="status">
      {gift?.photoUrl && <img src={gift.photoUrl} alt={`Gift ${gift.number}`} />}
      <p>{title}</p>
      <span>{detail}</span>
    </div>
  );
}

function Results({ state }) {
  return (
    <section>
      <div className="card">
        <h2>Scores</h2>
        <Scoreboard rows={state.scoreboard} />
      </div>
      <h2 className="section-title">Who brought what</h2>
      <MatchList gifts={state.gifts} />
    </section>
  );
}
