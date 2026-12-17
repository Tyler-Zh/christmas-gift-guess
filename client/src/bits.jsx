export function outcomeLabel(outcome) {
  if (outcome === 'right') return 'Right';
  if (outcome === 'wrong') return 'Wrong';
  if (outcome === 'skip') return 'Skip';
  if (outcome === 'none') return 'No guess';
  return 'Not opened';
}

export function Scoreboard({ rows }) {
  return (
    <ol className="scores">
      {rows.map((row) => (
        <li key={row.playerId}>
          <span>{row.name}</span>
          <strong>{row.isHost ? 'Skip' : row.score}</strong>
        </li>
      ))}
    </ol>
  );
}

export function MatchList({ gifts }) {
  return (
    <div className="match">
      {gifts.map((gift) => (
        <article key={gift.id}>
          {gift.photoUrl ? (
            <img src={gift.photoUrl} alt={`Gift ${gift.number}`} />
          ) : (
            <div className="placeholder">{gift.number}</div>
          )}
          <div>
            <h3>Gift {gift.number}</h3>
            <p>From {gift.giverName || '—'}</p>
            <p>Opened by {gift.openerName || '—'}</p>
            <p>Guess: {gift.guessedName || '—'}</p>
            <b className={`tag ${gift.outcome || 'closed'}`}>{outcomeLabel(gift.outcome)}</b>
          </div>
        </article>
      ))}
    </div>
  );
}

export function Banner({ error }) {
  if (!error) return null;
  return <p className="banner" role="alert">{error}</p>;
}
