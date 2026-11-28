import { useMemo } from 'react';
import { Link } from 'react-router';
import { ExternalLink, Trophy } from 'lucide-react';
import { useData } from '../../lib/data/context';
import { historyGames, isCounted, sideOf, sortedHistory, winnerSide } from '../../lib/engine/games';
import { establishedLevel } from '../../lib/engine/rating';
import { computeStandings } from '../../lib/engine/stats';
import { oneDecimal, pctRound } from '../../lib/format';
import { levelName } from '../../lib/levels';
import type { HistorySession, PlayerId } from '../../lib/types';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';

const HAND_LABEL = { left: 'Left-handed', right: 'Right-handed' } as const;
const POS_LABEL = { front: 'Front court', back: 'Back court', both: 'All-court' } as const;

const identityName = (id: PlayerId) => id;

/** Lightweight per-player scouting summary (avoids full partner/opponent/session-list replay). */
function quickPlayerSummary(history: Record<string, HistorySession>, pid: PlayerId) {
  let played = 0;
  let won = 0;
  let mvps = 0;
  const form: ('W' | 'L')[] = [];

  for (const [id, h] of sortedHistory(history)) {
    if (!h.players.includes(pid)) continue;
    const games = historyGames(id, h);
    let inSession = false;
    for (const g of games) {
      if (!isCounted(g)) continue;
      const side = sideOf(g, pid);
      if (!side) continue;
      inSession = true;
      played++;
      const win = winnerSide(g) === side;
      if (win) won++;
      form.push(win ? 'W' : 'L');
    }
    if (inSession) {
      const top = computeStandings(games, identityName)[0];
      if (top && top.playerId === pid && top.qualified && top.won > 0) mvps++;
    }
  }

  return { played, winRate: played > 0 ? won / played : 0, recent: form.slice(-5), mvps };
}

/**
 * Full scouting card shown while a player is on the auction block: photo, name (clickable to
 * profile), OpenSkill rating / level, all-time win rate & games, recent form, playing style,
 * and base price.
 */
export function ScoutingCard({ playerId, basePrice, tag }: { playerId: PlayerId; basePrice: number; tag?: string }) {
  const { playersById, nameOf, pathOf, history, ratings } = useData();
  const player = playersById.get(playerId);
  const name = nameOf(playerId);
  const rating = establishedLevel(ratings.get(playerId));
  const summary = useMemo(() => quickPlayerSummary(history, playerId), [history, playerId]);

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3.5">
        <Avatar name={name} photo={player?.photo} size={64} className="shrink-0 ring-2 ring-line" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {tag && <Badge tone="volt">{tag}</Badge>}
            <Badge tone="info">Base {basePrice}</Badge>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <Link to={pathOf(playerId)} target="_blank" rel="noreferrer" className="group inline-flex min-w-0 items-center gap-1.5 hover:underline">
              <h2 className="truncate text-2xl leading-tight font-extrabold tracking-tight">{name}</h2>
              <ExternalLink size={14} className="shrink-0 text-muted opacity-60 transition group-hover:opacity-100" />
            </Link>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {rating !== null ? (
              <span className="font-semibold text-primary-text">Rating {oneDecimal(rating)}</span>
            ) : (
              <span className="font-semibold text-ink">{levelName(player?.level ?? 3)}</span>
            )}
            {rating !== null && <span>· {levelName(player?.level ?? 3)}</span>}
            {player?.hand && <span>· {HAND_LABEL[player.hand]}</span>}
            {player?.position && <span>· {POS_LABEL[player.position]}</span>}
          </div>
        </div>
      </div>

      {player?.bio && <p className="text-sm text-muted">{player.bio}</p>}

      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface-2/80 p-2.5 text-center">
        <div>
          <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Win rate</p>
          <p className="font-score tabular mt-0.5 text-2xl leading-none font-black">{summary.played > 0 ? pctRound(summary.winRate) : '–'}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Games</p>
          <p className="font-score tabular mt-0.5 text-2xl leading-none font-black">{summary.played}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Form</p>
          {summary.recent.length > 0 ? (
            <div className="mt-1 flex items-center justify-center gap-1" aria-label={`Last ${summary.recent.length}: ${summary.recent.join(', ')}`}>
              {summary.recent.map((r, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={
                    r === 'W'
                      ? 'inline-flex size-5 items-center justify-center rounded-full bg-good-bg text-[10px] font-bold text-good'
                      : 'inline-flex size-5 items-center justify-center rounded-full bg-bad-bg text-[10px] font-bold text-bad'
                  }
                >
                  {r}
                </span>
              ))}
            </div>
          ) : (
            <p className="font-score mt-0.5 text-2xl leading-none font-black text-muted">–</p>
          )}
        </div>
      </div>

      {(summary.mvps > 0 || player?.racket) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {summary.mvps > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warn-bg px-2.5 py-0.5 font-semibold text-warn">
              <Trophy size={12} /> {summary.mvps} MVP{summary.mvps === 1 ? '' : 's'}
            </span>
          )}
          {player?.racket && <span className="rounded-full border border-line px-2.5 py-0.5">{player.racket}</span>}
        </div>
      )}
    </div>
  );
}
