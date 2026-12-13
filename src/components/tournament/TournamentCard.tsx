import { Link } from 'react-router';
import { ChevronRight, Swords } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useData, useGroup } from '../../lib/data/context';
import { courtLabel, isMultiCourt, liveMatches, nextMatch, nextReadyMatch } from '../../lib/engine/tournament';
import { formatTime, matchCode, shortDate } from '../../lib/format';
import type { Tournament } from '../../lib/types';
import { LiveDot } from '../ui/Badge';
import { Card } from '../ui/Card';
import { TeamScoreBar } from './TeamBits';

/** Home page card for a live or upcoming tournament: the team score, what's on court and what's next. */
export function TournamentCard({ t }: { t: Tournament }) {
  const { nameOf } = useData();
  const { href: groupUrl } = useGroup();
  const liveList = liveMatches(t);
  const multi = isMultiCourt(t);
  const next = nextReadyMatch(t) ?? nextMatch(t);
  const names = (ids: string[]) => ids.map(nameOf).join(' & ');
  const href = groupUrl(liveList.length === 1 ? `/tournaments/${t.id}/matches/${liveList[0].id}` : `/tournaments/${t.id}`);

  return (
    <Link to={href} className="group block">
      <Card className="overflow-hidden transition group-hover:-translate-y-0.5">
        <div className="flex items-center justify-between px-4 pt-3.5">
          <span
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-[0.14em] uppercase',
              liveList.length > 0 ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-muted',
            )}
          >
            {liveList.length > 0 ? <LiveDot /> : <Swords size={13} aria-hidden />}{' '}
            {t.status === 'upcoming' ? 'Tournament coming up' : multi && liveList.length > 1 ? `${liveList.length} courts live` : 'Tournament'}
          </span>
          <span className="text-sm text-muted">
            {shortDate(t.date)}
            {multi ? ` · ${t.courts} courts` : ''}
          </span>
        </div>
        <div className="space-y-3 px-4 pt-2 pb-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-[1.55rem] leading-tight font-extrabold tracking-[-0.03em]">{t.name}</h2>
            <ChevronRight className="shrink-0 text-muted transition group-hover:translate-x-0.5" size={22} />
          </div>
          <TeamScoreBar t={t} />
          {liveList.length > 0 && (
            <div className="space-y-1">
              {liveList.map((live) => (
                <p key={live.id} className="text-sm">
                  <span className="font-semibold text-accent">
                    {multi ? `${courtLabel(t, live.court)} · ${matchCode(live.order)}:` : `On court ${matchCode(live.order)}:`}
                  </span>{' '}
                  {names(live.a)} vs {names(live.b)}{' '}
                  <strong className="font-score tabular text-lg whitespace-nowrap">
                    {live.scoreA}–{live.scoreB}
                  </strong>
                </p>
              ))}
            </div>
          )}
          {next && (
            <p className="text-sm">
              <span className="font-semibold text-muted">
                {liveList.length > 0 ? 'Next' : 'First up'} {matchCode(next.order)}
                {multi ? ` · ${courtLabel(t, next.court)}` : ''}
                {next.time ? ` · ${formatTime(next.time)}` : ''}:
              </span>{' '}
              {names(next.a)} vs {names(next.b)}
            </p>
          )}
        </div>
      </Card>
    </Link>
  );
}
