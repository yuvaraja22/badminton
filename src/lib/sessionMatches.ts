import { matchChange } from './edits';
import { sortedMatches } from './engine/games';
import { scoresOf } from './engine/scoring';
import type { Lineup, Match, PlayerId, ScorerInfo, Session } from './types';

function lastNumber(session: Session): number {
  return sortedMatches(session).at(-1)?.number ?? 0;
}

function availableIds(session: Session): PlayerId[] {
  return Object.entries(session.attendees)
    .filter(([, a]) => a.status === 'available')
    .map(([id]) => id);
}

/** First currently live match in match-number order, if any (optionally excluding one match id). */
export function liveMatchOf(session: Session, excludeId?: string): Match | null {
  return sortedMatches(session).find((m) => m.status === 'live' && m.id !== excludeId) ?? null;
}

/** Normalize a match before saving (clears stale live log on score override, clears scorer when finished). */
export function prepareSavedMatch(session: Session, match: Match, now = Date.now()): { next: Match; change: string | null } {
  const before = session.matches[match.id];
  const available = new Set([...match.available, ...match.teamA, ...match.teamB]);
  const done = match.status !== 'live';
  const fromLog = match.log ? scoresOf(match.log) : null;
  const logStale = fromLog !== null && (fromLog.a !== match.scoreA || fromLog.b !== match.scoreB);
  const next: Match = {
    ...match,
    ...(logStale ? { log: '', typedPoints: 0 } : {}),
    available: [...available],
    scorer: done ? null : (match.scorer ?? null),
    completedAt: done ? (match.completedAt ?? now) : null,
  };
  return { next, change: matchChange(before, next) };
}

/**
 * Plan starting the next match on court. If a live match already exists in `session`, returns it
 * without creating a duplicate.
 */
export function planStartMatch(
  session: Session,
  lineup: Lineup,
  id: string,
  scorer?: ScorerInfo,
  now = Date.now(),
): { match: Match; created: boolean } {
  const existing = liveMatchOf(session);
  if (existing) return { match: existing, created: false };
  const available = new Set([...availableIds(session), ...lineup.teamA, ...lineup.teamB]);
  const match: Match = {
    id,
    number: lastNumber(session) + 1,
    teamA: lineup.teamA,
    teamB: lineup.teamB,
    scoreA: null,
    scoreB: null,
    status: 'live',
    available: [...available],
    ...(scorer ? { scorer: { ...scorer, at: now } } : {}),
    createdAt: now,
    completedAt: null,
  };
  return { match, created: true };
}

/**
 * Plan saving a live match's result and atomically starting the next match in one write.
 * Skips starting a new match if another live match is already on court or the saved match stays live.
 */
export function planSaveAndStartMatch(
  session: Session,
  match: Match,
  nextLineup: Lineup | null,
  nextId: string,
  now = Date.now(),
): { changed: Match[]; change: string | null; started: Match | null } {
  const { next: saved, change } = prepareSavedMatch(session, match, now);
  if (!nextLineup || saved.status === 'live' || liveMatchOf(session, saved.id)) {
    return { changed: [saved], change, started: null };
  }
  const available = new Set([...availableIds(session), ...nextLineup.teamA, ...nextLineup.teamB]);
  const started: Match = {
    id: nextId,
    number: Math.max(lastNumber(session), saved.number) + 1,
    teamA: nextLineup.teamA,
    teamB: nextLineup.teamB,
    scoreA: null,
    scoreB: null,
    status: 'live',
    available: [...available],
    createdAt: now,
    completedAt: null,
  };
  return { changed: [saved, started], change, started };
}
