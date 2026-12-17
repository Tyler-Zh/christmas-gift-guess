import { useEffect, useState } from 'react';
import { Banner, MatchList, Scoreboard } from './bits.jsx';
import { useChannel } from './useChannel.js';

const HOST_KEY = 'cgg-host-key';

export default function HostApp() {
  const [hostKey, setHostKey] = useState(() => localStorage.getItem(HOST_KEY) || '');
  const [draftKey, setDraftKey] = useState('');
  const [checkingKey, setCheckingKey] = useState(!localStorage.getItem(HOST_KEY));
  const [name, setName] = useState('');
  const [giverId, setGiverId] = useState('');
  const [error, setError] = useState('');
  const { state, connected, emit } = useChannel({ hostKey });

  useEffect(() => {
    if (hostKey) return undefined;
    let cancelled = false;
    fetch('/api/host-key')
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((data) => {
        if (cancelled || !data?.hostKey) return;
        localStorage.setItem(HOST_KEY, data.hostKey);
        setHostKey(data.hostKey);
      })
      .finally(() => {
        if (!cancelled) setCheckingKey(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hostKey]);

  async function run(event, payload) {
    setError('');
    const result = await emit(event, payload);
    if (!result.ok) setError(result.error || 'That did not work.');
    return result;
  }

  function saveKey(event) {
    event.preventDefault();
    const next = draftKey.trim().toUpperCase();
    if (!next) return;
    localStorage.setItem(HOST_KEY, next);
    setHostKey(next);
  }

  function clearKey() {
    localStorage.removeItem(HOST_KEY);
    setHostKey('');
    setDraftKey('');
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!giverId) {
      setError('Choose who gave this gift, then the photo.');
      return;
    }
    setError('');
    const body = new FormData();
    body.append('giverId', giverId);
    body.append('photo', file);
    const response = await fetch('/api/gifts', {
      method: 'POST',
      headers: { 'x-host-key': hostKey },
      body,
    });
    const result = await response.json().catch(() => ({ error: 'Upload failed.' }));
    if (!response.ok) setError(result.error || 'Upload failed.');
  }

  if (!hostKey) {
    return (
      <main className="shell wide">
        <header className="top">
          <p className="eyebrow">Private host desk</p>
          <h1>Gift Guess</h1>
        </header>
        <form className="card" onSubmit={saveKey}>
          <h2>Host key</h2>
          <p className="quiet">
            {checkingKey
              ? 'Checking this computer…'
              : 'Open this page on the computer running the game, or type the key from that terminal.'}
          </p>
          <input
            value={draftKey}
            onChange={(event) => setDraftKey(event.target.value)}
            placeholder="Host key"
            autoCapitalize="characters"
          />
          <button type="submit" className="primary">Unlock</button>
        </form>
      </main>
    );
  }

  const locked = state && state.phase !== 'setup' && state.phase !== 'lobby';

  return (
    <main className="shell wide">
      <header className="top">
        <p className="eyebrow">Private host desk — keep this screen off the TV</p>
        <h1>Gift Guess</h1>
        <p className="quiet">
          Join on your phone as Tyler Zhu. You will pick a number and skip the guess.
        </p>
      </header>
      <Banner error={error} />
      {!connected && <p className="quiet">Connecting…</p>}
      {state && !state.asHost && (
        <section className="card">
          <h2>That key does not match this game</h2>
          <button type="button" className="primary" onClick={clearKey}>Try another key</button>
        </section>
      )}
      {state?.asHost && (
        <>
          <section className="card">
            <h2>How to join</h2>
            <p>This screen is the answer key. Tapping a name here does not enter the game.</p>
            <a className="primary play-link" href="/">Play on this computer</a>
            <p>On a phone, open this address. Do not use localhost on a phone.</p>
            <ul className="links">
              {(state.joinUrls || []).map((url) => (
                <li key={url}><a href={url}>{url}</a></li>
              ))}
            </ul>
            {(state.joinUrls || []).length === 0 && (
              <p className="quiet">The phone address is printed in the terminal.</p>
            )}
          </section>

          <section className="card">
            <h2>Players</h2>
            <ul className="roster">
              {state.players.map((player) => (
                <li key={player.id}>
                  <span>{player.name}{player.isHost ? ' · host' : ''}</span>
                  <span className="row-actions">
                    {player.locked && (
                      <button type="button" onClick={() => run('host:unlock', { playerId: player.id })}>
                        Unlock phone
                      </button>
                    )}
                    {!player.isHost && !locked && (
                      <button type="button" onClick={() => run('host:removePlayer', { playerId: player.id })}>
                        Remove
                      </button>
                    )}
                    {locked && <b>{player.joined ? 'In' : 'Out'}</b>}
                  </span>
                </li>
              ))}
            </ul>
            {!locked && (
              <form
                className="inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  const next = name.trim();
                  if (!next) return;
                  run('host:addPlayer', { name: next }).then((result) => {
                    if (result?.ok) setName('');
                  });
                }}
              >
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Add a player"
                  maxLength={40}
                />
                <button type="submit">Add</button>
              </form>
            )}
          </section>

          <section className="card">
            <h2>Gifts</h2>
            <p className="quiet">One photo per player. Each person gives exactly one gift.</p>
            {!locked && (
              <div className="inline">
                <select value={giverId} onChange={(event) => setGiverId(event.target.value)}>
                  <option value="">Who gave it?</option>
                  {state.players.map((player) => (
                    <option key={player.id} value={player.id}>{player.name}</option>
                  ))}
                </select>
                <label className="file">
                  Add photo
                  <input type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={upload} />
                </label>
              </div>
            )}
            <div className="gift-edit">
              {state.gifts.map((gift) => (
                <article key={gift.id}>
                  {gift.photoUrl && <img src={gift.photoUrl} alt={`Gift ${gift.number}`} />}
                  <div>
                    <strong>#{gift.number}</strong>
                    <select
                      value={gift.giverId || ''}
                      disabled={locked}
                      onChange={(event) => run('host:setGiver', { giftId: gift.id, giverId: event.target.value })}
                    >
                      <option value="" disabled>Giver</option>
                      {state.players.map((player) => (
                        <option key={player.id} value={player.id}>{player.name}</option>
                      ))}
                    </select>
                    {!locked && (
                      <button type="button" onClick={() => run('host:removeGift', { giftId: gift.id })}>
                        Remove
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {state.phase === 'setup' && (
              <button
                type="button"
                className="primary"
                disabled={Boolean(state.startBlock)}
                onClick={() => run('host:openLobby')}
              >
                Open the room
              </button>
            )}
            {state.startBlock && <p className="quiet">{state.startBlock}</p>}
            {state.phase === 'lobby' && (
              <>
                <p className="quiet">
                  {state.missing.length ? `Waiting for ${state.missing.join(', ')}.` : 'Everyone is in.'}
                </p>
                <button
                  type="button"
                  className="primary"
                  disabled={state.missing.length > 0 || Boolean(state.startBlock)}
                  onClick={() => run('host:drawOrder')}
                >
                  Draw order
                </button>
              </>
            )}
            {state.phase === 'play' && (
              <button type="button" className="primary" onClick={() => run('host:skipTurn')}>
                Skip this action
              </button>
            )}
          </section>

          <section className="card key">
            <h2>Answer key</h2>
            <ul className="key-list">
              {state.gifts.map((gift) => (
                <li key={gift.id}>
                  <span>#{gift.number}</span>
                  <span>{gift.giverName || 'No giver yet'}</span>
                </li>
              ))}
            </ul>
          </section>

          {state.phase === 'results' && (
            <section>
              <div className="card">
                <h2>Scores</h2>
                <Scoreboard rows={state.scoreboard} />
              </div>
              <MatchList gifts={state.gifts} />
            </section>
          )}
        </>
      )}
    </main>
  );
}
