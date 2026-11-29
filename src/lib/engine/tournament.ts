import { listJoin, matchCode } from '../format';
import { teamName } from '../teamColors';
import { MAX_COURT_NAME, MAX_COURTS, type GameRecord, type HistorySession, type MatchKind, type PlayerId, type TeamKey, type Tournament, type TournamentMatch } from '../types';
import { rallySummary, type RallyGame, type RallySummary } from './rally';
import { buildReport, type SessionReport } from './report';
import { maxPointsFor, type Side } from './scoring';

/**
 * Team tournaments: two teams, matches set up by hand or auto-generated (doubles and singles), each one game to 21,
 * won by 2 and capped at 30, scored live point by point across one or more courts. Once finished, its matches count in the stats like a session's.
 */

export const DEFAULT_TOURNAMENT_NAME = 'Team Tournament';

export { addPoint, gameState, maxPointsFor, rallyState, scoresOf, undoPoint, validFinalScore, type GameState, type Side } from './scoring';

export const sideKey = (s: Side): TeamKey => (s === 'A' ? 'a' : 'b');

// ---------------------------------------------------------------- courts

export function clampCourts(n: number): number {
  return Math.min(MAX_COURTS, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));
}

export function isMultiCourt(t: Pick<Tournament, 'courts'>): boolean {
  return t.courts > 1;
}

/** 1-based court numbers active on this tournament: [1], [1, 2], … */
export function courtNumbers(t: Pick<Tournament, 'courts'>): number[] {
  return Array.from({ length: clampCourts(t.courts) }, (_, i) => i + 1);
}

/** Display label for a 1-based court number: custom venue name when set, else "Court N". */
export function courtLabel(t: Pick<Tournament, 'courtNames'>, court: number): string {
  return t.courtNames?.[String(court)]?.trim() || `Court ${court}`;
}

/** Matches in schedule order. */
export function tournamentMatches(t: Pick<Tournament, 'matches'>): TournamentMatch[] {
  return Object.values(t.matches).sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
}

/** All matches currently on court, sorted by court number then schedule order. */
export function liveMatches(t: Pick<Tournament, 'matches'>): TournamentMatch[] {
  return tournamentMatches(t)
    .filter((m) => m.status === 'live')
    .sort((x, y) => x.court - y.court || x.order - y.order);
}

export function liveMatch(t: Pick<Tournament, 'matches'>): TournamentMatch | null {
  return liveMatches(t)[0] ?? null;
}

export function liveMatchOnCourt(t: Pick<Tournament, 'matches'>, court: number): TournamentMatch | null {
  return liveMatches(t).find((m) => m.court === court) ?? null;
}

/** Active courts (1..t.courts) that don't currently have a live match. */
export function freeCourts(t: Pick<Tournament, 'courts' | 'matches'>): number[] {
  const busy = new Set(liveMatches(t).map((m) => m.court));
  return courtNumbers(t).filter((c) => !busy.has(c));
}

export interface LivePlayerConflict {
  playerId: PlayerId;
  match: TournamentMatch;
}

/** Players from `players` who are currently playing in another live match. */
export function livePlayerConflicts(t: Pick<Tournament, 'matches'>, players: PlayerId[], excludeMatchId?: string): LivePlayerConflict[] {
  const out: LivePlayerConflict[] = [];
  const seen = new Set<PlayerId>();
  const live = liveMatches(t).filter((m) => m.id !== excludeMatchId);
  for (const playerId of players) {
    if (seen.has(playerId)) continue;
    const match = live.find((m) => m.a.includes(playerId) || m.b.includes(playerId));
    if (match) {
      seen.add(playerId);
      out.push({ playerId, match });
    }
  }
  return out;
}

export type StartCheck =
  | { ok: true; court: number; reassigned: boolean; freeCourts: number[] }
  | { ok: false; reason: 'players_busy'; conflicts: LivePlayerConflict[] }
  | { ok: false; reason: 'all_courts_busy'; live: TournamentMatch[] };

/**
 * Whether a match can go on court right now:
 * - Blocks if any of its players is already live on another court.
 * - Blocks if every active court already has a live match.
 * - Uses its assigned court when free; otherwise flags `reassigned: true` with the available free court(s).
 */
export function checkStartMatch(t: Pick<Tournament, 'courts' | 'matches'>, m: TournamentMatch): StartCheck {
  const conflicts = livePlayerConflicts(t, [...m.a, ...m.b], m.id);
  if (conflicts.length > 0) return { ok: false, reason: 'players_busy', conflicts };
  const free = freeCourts(t);
  if (free.length === 0) return { ok: false, reason: 'all_courts_busy', live: liveMatches(t) };
  if (free.includes(m.court)) return { ok: true, court: m.court, reassigned: false, freeCourts: free };
  return { ok: true, court: free[0], reassigned: true, freeCourts: free };
}

/** Human-readable reason why a match can't start (or reopen) right now. */
export function startConflictMessage(
  t: Pick<Tournament, 'courts' | 'courtNames'>,
  check: Extract<StartCheck, { ok: false }>,
  nameOf: (id: PlayerId) => string,
): string {
  const multi = isMultiCourt(t);
  if (check.reason === 'players_busy') {
    const byMatch = new Map<string, { match: TournamentMatch; names: string[] }>();
    for (const c of check.conflicts) {
      const entry = byMatch.get(c.match.id) ?? { match: c.match, names: [] };
      entry.names.push(nameOf(c.playerId));
      byMatch.set(c.match.id, entry);
    }
    const groups = [...byMatch.values()];
    if (groups.length === 1) {
      const { match, names } = groups[0];
      const verb = names.length === 1 ? 'is' : 'are';
      const where = multi ? ` on ${courtLabel(t, match.court)}` : '';
      return `${listJoin(names)} ${verb} still playing ${matchCode(match.order)}${where}. Finish it first.`;
    }
    const parts = groups.map(({ match, names }) => `${listJoin(names)} (${matchCode(match.order)})`);
    return `${listJoin(parts)} are already on court. Finish those matches first.`;
  }
  if (!multi && check.live[0]) {
    return `${matchCode(check.live[0].order)} is still on court. Finish it first.`;
  }
  return `All ${t.courts} courts are busy. Finish a live match first.`;
}

/** The first match not played yet. */
export function nextMatch(t: Pick<Tournament, 'matches'>): TournamentMatch | null {
  return tournamentMatches(t).find((m) => m.status === 'scheduled') ?? null;
}

/**
 * The next scheduled match that can actually start (none of its players are currently live).
 * When `preferredCourt` is free, prefers a scheduled match assigned to that court first.
 */
export function nextReadyMatch(t: Pick<Tournament, 'courts' | 'matches'>, preferredCourt?: number): TournamentMatch | null {
  const free = freeCourts(t);
  const ready = tournamentMatches(t).filter((m) => m.status === 'scheduled' && livePlayerConflicts(t, [...m.a, ...m.b], m.id).length === 0);
  if (!ready.length) return null;
  if (preferredCourt !== undefined && free.includes(preferredCourt)) {
    const onPreferred = ready.find((m) => m.court === preferredCourt);
    if (onPreferred) return onPreferred;
  }
  if (free.length > 0) {
    const onFree = ready.find((m) => free.includes(m.court));
    if (onFree) return onFree;
  }
  return ready[0];
}

// ---------------------------------------------------------------- scoring

/** A match's target and cap: its own when changed (e.g. cut to 15), else the tournament's. */
export function rulesFor(t: Pick<Tournament, 'pointsToWin' | 'maxPoints'>, m: Pick<TournamentMatch, 'pointsToWin' | 'maxPoints'>): { pointsToWin: number; maxPoints: number } {
  if (!m.pointsToWin) return { pointsToWin: t.pointsToWin, maxPoints: t.maxPoints };
  return { pointsToWin: m.pointsToWin, maxPoints: m.maxPoints ?? maxPointsFor(m.pointsToWin) };
}

/** A tournament match as the rally stats see it, with its own target and cap. */
export function rallyGameOf(t: Pick<Tournament, 'pointsToWin' | 'maxPoints'>, m: TournamentMatch): RallyGame {
  return { ...m, ...rulesFor(t, m) };
}

/** Point-by-point stats for every finished match, in schedule order. */
export function tournamentRally(t: Tournament): RallySummary {
  return rallySummary(tournamentMatches(t).map((m) => rallyGameOf(t, m)));
}

// ---------------------------------------------------------------- results

export function matchWinner(m: Pick<TournamentMatch, 'status' | 'scoreA' | 'scoreB'>): TeamKey | null {
  if (m.status !== 'completed' || m.scoreA === m.scoreB) return null;
  return m.scoreA > m.scoreB ? 'a' : 'b';
}

export interface TeamScore {
  /** Matches won by each team (finished matches only). */
  won: Record<TeamKey, number>;
  /** Points scored by each team in finished matches. */
  points: Record<TeamKey, number>;
  played: number;
  remaining: number;
  /** Ahead on matches won, then on points; null when level. */
  leader: TeamKey | null;
}

/** Most matches won wins; total points break a tie (e.g. when matches go unplayed). */
export function teamScore(t: Pick<Tournament, 'matches'>): TeamScore {
  const won = { a: 0, b: 0 };
  const points = { a: 0, b: 0 };
  let played = 0;
  let remaining = 0;
  for (const m of Object.values(t.matches)) {
    if (m.status !== 'completed') {
      remaining += 1;
      continue;
    }
    played += 1;
    points.a += m.scoreA;
    points.b += m.scoreB;
    const w = matchWinner(m);
    if (w) won[w] += 1;
  }
  const leader = won.a !== won.b ? (won.a > won.b ? 'a' : 'b') : points.a !== points.b ? (points.a > points.b ? 'a' : 'b') : null;
  return { won, points, played, remaining, leader };
}

/** "Smashers win 9–6", "Team B lead 3–2", "Level at 4–4", or who leads on points when the matches are level. */
export function resultLine(t: Tournament): string {
  const s = teamScore(t);
  if (s.played === 0) return 'No matches played yet.';
  const done = t.status === 'completed';
  if (s.leader === null) return done ? `A draw: ${s.won.a}–${s.won.b} on matches and level on points` : `Level at ${s.won.a}–${s.won.b}`;
  const name = teamName(t, s.leader);
  const [hi, lo] = [s.won[s.leader], s.won[s.leader === 'a' ? 'b' : 'a']];
  if (hi === lo) return `${name} ${done ? 'win' : 'lead'} on points (${hi}–${lo} on matches)`;
  return `${name} ${done ? 'win' : 'lead'} ${hi}–${lo}`;
}

/** Which team a player is listed on: one of them, both (the common player), or none. */
export function playerTeam(t: Pick<Tournament, 'teams'>, id: PlayerId): TeamKey | 'both' | null {
  const a = t.teams.a.players.includes(id);
  const b = t.teams.b.players.includes(id);
  return a && b ? 'both' : a ? 'a' : b ? 'b' : null;
}

export interface TournamentPlayerLine {
  playerId: PlayerId;
  team: TeamKey | 'both';
  /** Matches in the schedule, by type. */
  doubles: number;
  singles: number;
  played: number;
  won: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
}

/** Every listed player's schedule and record: best record first. */
export function playerRecords(t: Pick<Tournament, 'teams' | 'matches'>): TournamentPlayerLine[] {
  const lines = new Map<PlayerId, TournamentPlayerLine>();
  for (const id of new Set([...t.teams.a.players, ...t.teams.b.players])) {
    lines.set(id, { playerId: id, team: playerTeam(t, id)!, doubles: 0, singles: 0, played: 0, won: 0, lost: 0, pointsFor: 0, pointsAgainst: 0 });
  }
  for (const m of Object.values(t.matches)) {
    const winner = matchWinner(m);
    for (const side of ['a', 'b'] as const) {
      for (const id of m[side]) {
        const line = lines.get(id);
        if (!line) continue;
        line[m.kind] += 1;
        if (m.status !== 'completed') continue;
        line.played += 1;
        const [f, a] = side === 'a' ? [m.scoreA, m.scoreB] : [m.scoreB, m.scoreA];
        line.pointsFor += f;
        line.pointsAgainst += a;
        if (winner === side) line.won += 1;
        else if (winner) line.lost += 1;
      }
    }
  }
  return [...lines.values()].sort(
    (x, y) => y.won - x.won || y.pointsFor - y.pointsAgainst - (x.pointsFor - x.pointsAgainst) || x.lost - y.lost || (x.playerId < y.playerId ? -1 : 1),
  );
}

// ---------------------------------------------------------------- setting up matches

export const sideSize = (kind: MatchKind): number => (kind === 'doubles' ? 2 : 1);

/**
 * Why a lineup can't be used, or null when it can: the right number of players per side, each side
 * from its own team's list (the common player is on both), and nobody on both sides.
 */
export function checkMatch(t: Pick<Tournament, 'teams'>, kind: MatchKind, a: PlayerId[], b: PlayerId[], nameOf: (id: PlayerId) => string = (id) => id): string | null {
  const n = sideSize(kind);
  if (a.length !== n || b.length !== n) return `Pick ${n === 2 ? 'two players' : 'one player'} for each side.`;
  if (new Set(a).size !== a.length || new Set(b).size !== b.length) return 'Pick different players.';
  const both = a.find((id) => b.includes(id));
  if (both) return `${nameOf(both)} can't play on both sides.`;
  const outA = a.find((id) => !t.teams.a.players.includes(id));
  if (outA) return `${nameOf(outA)} isn't on the first team.`;
  const outB = b.find((id) => !t.teams.b.players.includes(id));
  if (outB) return `${nameOf(outB)} isn't on the second team.`;
  return null;
}

/**
 * Group matches in schedule order into simultaneous waves: a new wave starts whenever a court is
 * already taken in the current wave or any player in the match is already playing in that wave.
 */
export function scheduleWaves<T extends { court: number; a: PlayerId[]; b: PlayerId[] }>(matches: T[], courts: number): T[][] {
  const cap = clampCourts(courts);
  if (cap <= 1) return matches.map((m) => [m]);
  const waves: T[][] = [];
  let wave: T[] = [];
  let usedCourts = new Set<number>();
  let usedPlayers = new Set<PlayerId>();
  for (const m of matches) {
    const players = [...m.a, ...m.b];
    const clash = wave.length >= cap || usedCourts.has(m.court) || players.some((p) => usedPlayers.has(p));
    if (clash && wave.length > 0) {
      waves.push(wave);
      wave = [];
      usedCourts = new Set();
      usedPlayers = new Set();
    }
    wave.push(m);
    usedCourts.add(m.court);
    for (const p of players) usedPlayers.add(p);
  }
  if (wave.length > 0) waves.push(wave);
  return waves;
}

/** Group matches purely by court slots (doesn't split on shared players), used to spot untimed overlaps. */
function courtSlotWaves<T extends { court: number }>(matches: T[], courts: number): T[][] {
  const cap = clampCourts(courts);
  if (cap <= 1) return matches.map((m) => [m]);
  const waves: T[][] = [];
  let wave: T[] = [];
  let usedCourts = new Set<number>();
  for (const m of matches) {
    if (wave.length > 0 && (wave.length >= cap || usedCourts.has(m.court))) {
      waves.push(wave);
      wave = [];
      usedCourts = new Set();
    }
    wave.push(m);
    usedCourts.add(m.court);
  }
  if (wave.length > 0) waves.push(wave);
  return waves;
}

export interface ScheduledOverlap {
  match: TournamentMatch;
  players: PlayerId[];
}

/**
 * Matches on a *different* court that overlap this slot and share at least one player.
 * Ignores already-completed matches. Uses match times when set (within one match duration,
 * midnight-wrap aware), or court-slot waves when untimed.
 */
export function scheduledOverlaps(
  t: Pick<Tournament, 'courts' | 'matches' | 'schedule'>,
  candidate: { id?: string; order: number; court: number; time: string | null; players: PlayerId[] },
): ScheduledOverlap[] {
  if (t.courts <= 1 || candidate.players.length === 0) return [];
  const playerSet = new Set(candidate.players);
  const minGap = Math.max(1, t.schedule.minutes || 15);
  const all = tournamentMatches(t).filter((m) => m.id !== candidate.id && m.status !== 'completed');

  let peers: TournamentMatch[];
  if (candidate.time) {
    peers = all.filter((m) => m.court !== candidate.court && m.time !== null && Math.abs(minutesBetween(m.time, candidate.time!)) < minGap);
  } else {
    type SlotEntry = { kind: 'candidate'; order: number; court: number } | { kind: 'match'; order: number; court: number; m: TournamentMatch };
    const untimed: SlotEntry[] = all
      .filter((m) => m.time === null)
      .map((m) => ({ kind: 'match' as const, order: m.order, court: m.court, m }));
    untimed.push({ kind: 'candidate', order: candidate.order, court: candidate.court });
    untimed.sort((x, y) => x.order - y.order || (x.kind === 'candidate' ? -1 : 1));
    const wave = courtSlotWaves(untimed, t.courts).find((w) => w.some((e) => e.kind === 'candidate')) ?? [];
    peers = wave.flatMap((e) => (e.kind === 'match' && e.court !== candidate.court ? [e.m] : []));
  }

  const out: ScheduledOverlap[] = [];
  for (const m of peers) {
    const shared = [...new Set([...m.a, ...m.b])].filter((p) => playerSet.has(p));
    if (shared.length > 0) out.push({ match: m, players: shared });
  }
  return out;
}

export interface BackToBackResult {
  players: PlayerId[];
  matches: TournamentMatch[];
}

/**
 * Players (and matches) from the immediately preceding match (1 court) or preceding wave (multi-court).
 * On timed multi-court schedules, handles staggered court start times (any earlier match within one
 * match-duration window of the nearest preceding match, plus the previous match on the same court)
 * and midnight rollover.
 */
export function backToBackDetails(
  t: Pick<Tournament, 'matches'> & Partial<Pick<Tournament, 'courts' | 'schedule'>>,
  order: number,
  players: PlayerId[],
  options?: { id?: string; court?: number; time?: string | null },
): BackToBackResult {
  if (players.length === 0) return { players: [], matches: [] };
  const courts = t.courts ?? 1;
  const all = tournamentMatches(t).filter((m) => m.id !== options?.id);
  if (courts <= 1) {
    const before = all.filter((m) => m.order < order).at(-1);
    if (!before) return { players: [], matches: [] };
    const prev = new Set([...before.a, ...before.b]);
    const hit = [...new Set(players)].filter((id) => prev.has(id));
    return hit.length ? { players: hit, matches: [before] } : { players: [], matches: [] };
  }

  const minGap = Math.max(1, t.schedule?.minutes || 15);
  const court = options?.court ?? 1;
  let prevWave: TournamentMatch[] = [];
  if (options?.time) {
    const earlier = all
      .filter((m) => m.time !== null)
      .map((m) => ({ m, gap: minutesBetween(m.time!, options.time!) }))
      .filter(({ m, gap }) => (m.court === court ? gap > 0 : gap >= minGap));
    if (earlier.length > 0) {
      const nearestGap = Math.min(...earlier.map((e) => e.gap));
      prevWave = earlier.filter((e) => e.gap < nearestGap + minGap).map((e) => e.m);
    }
  } else {
    type SlotEntry = { kind: 'candidate'; order: number; court: number } | { kind: 'match'; order: number; court: number; m: TournamentMatch };
    const entries: SlotEntry[] = all.map((m) => ({ kind: 'match' as const, order: m.order, court: m.court, m }));
    entries.push({ kind: 'candidate', order, court });
    entries.sort((x, y) => x.order - y.order || (x.kind === 'candidate' ? -1 : 1));
    const waves = courtSlotWaves(entries, courts);
    const idx = waves.findIndex((w) => w.some((e) => e.kind === 'candidate'));
    if (idx > 0) prevWave = waves[idx - 1].flatMap((e) => (e.kind === 'match' ? [e.m] : []));
  }

  const hitPlayers: PlayerId[] = [];
  const hitMatches = new Set<TournamentMatch>();
  for (const id of new Set(players)) {
    const found = prevWave.filter((m) => m.a.includes(id) || m.b.includes(id));
    if (found.length > 0) {
      hitPlayers.push(id);
      for (const m of found) hitMatches.add(m);
    }
  }
  return { players: hitPlayers, matches: [...hitMatches] };
}

/** Players of a match who also play the match (or wave) right before it in the schedule. */
export function backToBack(
  t: Pick<Tournament, 'matches'> & Partial<Pick<Tournament, 'courts' | 'schedule'>>,
  order: number,
  players: PlayerId[],
  options?: { id?: string; court?: number; time?: string | null },
): PlayerId[] {
  return backToBackDetails(t, order, players, options).players;
}

/** Scheduled matches a player is in for a given team (blocks taking them off that team). */
export function matchesFor(t: Pick<Tournament, 'matches'>, id: PlayerId, team: TeamKey): TournamentMatch[] {
  return tournamentMatches(t).filter((m) => m[team].includes(id));
}

// ---------------------------------------------------------------- times

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** "19:45" + 30 → "20:15" (wraps past midnight). */
export function addMinutes(hhmm: string, minutes: number): string {
  const total = (((toMinutes(hhmm) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Signed minutes from `from` to `to`, normalized to the shortest direction around a 24h clock
 * (-720, +720], so "23:50" → "00:05" is +15 and "19:00" → "19:20" is +20.
 */
export function minutesBetween(from: string, to: string): number {
  let diff = toMinutes(to) - toMinutes(from);
  if (diff > 720) diff -= 1440;
  else if (diff <= -720) diff += 1440;
  return diff;
}

/** Latest time in `times`, anchored to `anchor` (e.g. schedule start) so post-midnight times rank later. */
function latestTime(times: (string | null)[], anchor: string | null): string | null {
  const valid = times.filter((x): x is string => Boolean(x));
  if (!valid.length) return null;
  const base = toMinutes(anchor ?? valid[0]);
  const rel = (t: string) => (toMinutes(t) - base + 1440) % 1440;
  return valid.reduce((best, cur) => (rel(cur) >= rel(best) ? cur : best));
}

/** Times for `count` sequential matches from a start time, `minutes` apart. */
export function fillTimes(start: string, minutes: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMinutes(start, i * minutes));
}

/** Times for a list of matches across `courts`: simultaneous non-clashing waves share a start time. */
export function fillScheduleTimes(start: string, minutes: number, matches: Pick<TournamentMatch, 'court' | 'a' | 'b'>[], courts = 1): string[] {
  if (courts <= 1) return fillTimes(start, minutes, matches.length);
  const out: string[] = [];
  const waves = scheduleWaves(matches, courts);
  waves.forEach((wave, w) => {
    const time = addMinutes(start, w * minutes);
    for (let i = 0; i < wave.length; i++) out.push(time);
  });
  return out;
}

/** Suggested court and time for the next match added to the end of the schedule. */
export function nextSlot(t: Pick<Tournament, 'matches' | 'schedule'> & Partial<Pick<Tournament, 'courts'>>): { court: number; time: string | null } {
  const courts = clampCourts(t.courts ?? 1);
  const list = tournamentMatches(t);
  const latestAll = latestTime(
    list.map((m) => m.time),
    t.schedule.start,
  );
  if (courts <= 1) {
    return { court: 1, time: latestAll ? addMinutes(latestAll, t.schedule.minutes) : t.schedule.start };
  }
  if (list.length === 0) return { court: 1, time: t.schedule.start };
  const lastWave = scheduleWaves(list, courts).at(-1) ?? [];
  const usedCourts = new Set(lastWave.map((m) => m.court));
  const openCourt = Array.from({ length: courts }, (_, i) => i + 1).find((c) => !usedCourts.has(c));
  if (openCourt !== undefined) {
    const waveTime = latestTime(
      lastWave.map((m) => m.time),
      t.schedule.start,
    );
    if (waveTime) return { court: openCourt, time: waveTime };
    return { court: openCourt, time: latestAll ? addMinutes(latestAll, t.schedule.minutes) : t.schedule.start };
  }
  return { court: 1, time: latestAll ? addMinutes(latestAll, t.schedule.minutes) : t.schedule.start };
}

/** A sensible time for a match added at the end: fills the current wave on multi-court, or advances after the latest timed match. */
export function nextTime(t: Pick<Tournament, 'matches' | 'schedule'> & Partial<Pick<Tournament, 'courts'>>): string | null {
  return nextSlot(t).time;
}

/** Start time for a brand-new wave appended after existing matches (e.g. from "Create matches"). */
export function nextWaveTime(t: Pick<Tournament, 'matches' | 'schedule'>): string | null {
  const latest = latestTime(
    tournamentMatches(t).map((m) => m.time),
    t.schedule.start,
  );
  if (latest) return addMinutes(latest, t.schedule.minutes);
  return t.schedule.start;
}

// ---------------------------------------------------------------- mutation planners (pure, tested)

export function cleanCourtNames(
  raw: Record<string, string> | undefined,
  courts: number,
  historical?: Record<string, string>,
  keepHistorical?: Set<number>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (let c = 1; c <= courts; c++) {
    const label = raw?.[String(c)]?.trim().slice(0, MAX_COURT_NAME);
    if (label) out[String(c)] = label;
  }
  if (historical && keepHistorical) {
    for (const c of keepHistorical) {
      if (c > courts) {
        const label = historical[String(c)]?.trim().slice(0, MAX_COURT_NAME);
        if (label) out[String(c)] = label;
      }
    }
  }
  return out;
}

export type StartValidation = { ok: true; court: number; match: TournamentMatch } | { ok: false; message: string };

/** Server-fresh validation before putting a match on court (used inside Firestore transactions too). */
export function validateMatchStart(
  t: Pick<Tournament, 'courts' | 'courtNames' | 'matches'>,
  matchId: string,
  requestedCourt: number | undefined,
  mode: 'start' | 'reopen',
  nameOf: (id: PlayerId) => string = (id) => id,
): StartValidation {
  const match = t.matches[matchId];
  if (!match) return { ok: false, message: 'Match not found.' };
  if (match.status === 'live') return { ok: false, message: `${matchCode(match.order)} is already on court.` };
  if (mode === 'start' && match.status !== 'scheduled') return { ok: false, message: `${matchCode(match.order)} has already been played.` };
  if (mode === 'reopen' && match.status !== 'completed') return { ok: false, message: `${matchCode(match.order)} isn't finished yet.` };
  const check = checkStartMatch(t, match);
  if (!check.ok) return { ok: false, message: startConflictMessage(t, check, nameOf) };
  const targetCourt = requestedCourt !== undefined ? clampCourts(requestedCourt) : check.court;
  if (!check.freeCourts.includes(targetCourt)) {
    const blocker = liveMatchOnCourt(t, targetCourt);
    return {
      ok: false,
      message: blocker
        ? `${courtLabel(t, targetCourt)} is already playing ${matchCode(blocker.order)}. Pick another court.`
        : `${courtLabel(t, targetCourt)} isn't available.`,
    };
  }
  return { ok: true, court: targetCourt, match };
}

export type DetailsUpdatePlan =
  | { ok: false; liveRemoved: TournamentMatch[]; message: string }
  | { ok: true; courts: number; courtNames: Record<string, string>; reassigned: Record<string, number> };

/**
 * Plan updating court count and labels:
 * - Blocks if any live match is on a court > newCourts.
 * - Preserves historical custom names for completed matches on removed courts.
 * - Reassigns any scheduled match with `court > newCourts` to the least-conflicting active court
 *   (avoiding same-time same-court collisions first, then balancing scheduled load across courts).
 */
export function planDetailsUpdate(
  t: Pick<Tournament, 'courts' | 'courtNames' | 'matches' | 'schedule'>,
  patch: { courts: number; courtNames?: Record<string, string> },
): DetailsUpdatePlan {
  const courts = clampCourts(patch.courts);
  const liveRemoved = liveMatches(t).filter((m) => m.court > courts);
  if (liveRemoved.length > 0) {
    return {
      ok: false,
      liveRemoved,
      message: `Finish ${listJoin(liveRemoved.map((m) => `${matchCode(m.order)} (${courtLabel(t, m.court)})`))} before reducing to ${courts} ${courts === 1 ? 'court' : 'courts'}.`,
    };
  }
  const completedCourts = new Set(Object.values(t.matches).filter((m) => m.status === 'completed').map((m) => m.court));
  const courtNames = cleanCourtNames(patch.courtNames, courts, t.courtNames, completedCourts);

  const minGap = Math.max(1, t.schedule.minutes || 15);
  const scheduled = tournamentMatches(t).filter((m) => m.status === 'scheduled');
  const stayingByCourt = new Map<number, TournamentMatch[]>();
  for (let c = 1; c <= courts; c++) stayingByCourt.set(c, []);
  for (const m of scheduled) {
    if (m.court <= courts) stayingByCourt.get(m.court)!.push(m);
  }

  const reassigned: Record<string, number> = {};
  for (const m of scheduled) {
    if (m.court <= courts) continue;
    let bestCourt = 1;
    let bestCollisions = Infinity;
    let bestLoad = Infinity;
    for (let c = 1; c <= courts; c++) {
      const existing = stayingByCourt.get(c)!;
      const collisions = m.time ? existing.filter((x) => x.time && Math.abs(minutesBetween(x.time, m.time!)) < minGap).length : 0;
      const load = existing.length;
      if (collisions < bestCollisions || (collisions === bestCollisions && load < bestLoad)) {
        bestCourt = c;
        bestCollisions = collisions;
        bestLoad = load;
      }
    }
    reassigned[m.id] = bestCourt;
    stayingByCourt.get(bestCourt)!.push(m);
  }
  return { ok: true, courts, courtNames, reassigned };
}

export type MoveMatchPlan =
  | { ok: false; reason: string }
  | { ok: true; fields: Record<string, unknown> };

/**
 * Plan swapping a match with the adjacent match (-1 or +1).
 * In unified view (`withinCourt === undefined`), swaps order, time, and court — and aborts cleanly
 * if swapping courts would move an actively live match onto a different court.
 * In single-court filtered view, swaps order and time within that court.
 */
export function planMoveMatch(t: Pick<Tournament, 'matches'>, matchId: string, dir: -1 | 1, withinCourt?: number): MoveMatchPlan {
  const all = tournamentMatches(t);
  const list = withinCourt !== undefined ? all.filter((m) => m.court === withinCourt) : all;
  const i = list.findIndex((m) => m.id === matchId);
  const other = list[i + dir];
  if (i < 0 || !other) return { ok: false, reason: '' };
  const m = list[i];
  if (withinCourt === undefined && m.court !== other.court && (m.status === 'live' || other.status === 'live')) {
    const liveOne = m.status === 'live' ? m : other;
    return { ok: false, reason: `Finish ${matchCode(liveOne.order)} before swapping it with another court.` };
  }
  const fields: Record<string, unknown> = {
    [`matches.${m.id}.order`]: other.order,
    [`matches.${other.id}.order`]: m.order,
    [`matches.${m.id}.time`]: other.time,
    [`matches.${other.id}.time`]: m.time,
  };
  if (withinCourt === undefined && m.court !== other.court) {
    fields[`matches.${m.id}.court`] = other.court;
    fields[`matches.${other.id}.court`] = m.court;
  }
  return { ok: true, fields };
}

export type TimeShiftScope = 'none' | 'court' | 'all';

/** Plan time updates when changing one match's time and optionally shifting later matches. */
export function planTimeShift(t: Pick<Tournament, 'matches'>, matchId: string, time: string | null, shift: TimeShiftScope = 'none'): Record<string, string | null> {
  const target = t.matches[matchId];
  if (!target) return {};
  const out: Record<string, string | null> = { [matchId]: time };
  if (shift !== 'none' && time && target.time) {
    const delta = minutesBetween(target.time, time);
    for (const m of tournamentMatches(t)) {
      if (m.order > target.order && m.time && (shift === 'all' || m.court === target.court)) {
        out[m.id] = addMinutes(m.time, delta);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- stats

/**
 * A finished tournament in the same compact form as a session in meta/history, so its matches count
 * in the leaderboard, profiles, partnerships and ratings exactly like session matches (singles too).
 * Null until the tournament is finished or when nothing was played.
 */
export function tournamentHistory(t: Tournament): HistorySession | null {
  if (t.status !== 'completed') return null;
  const played = tournamentMatches(t).filter((m) => m.status === 'completed' && m.scoreA !== m.scoreB);
  if (!played.length) return null;
  return {
    kind: 'tournament',
    date: t.date,
    title: t.name,
    pointsToWin: t.pointsToWin,
    players: [...new Set(played.flatMap((m) => [...m.a, ...m.b]))],
    levels: {},
    m: played.map((m) => ({
      n: m.order,
      a: m.a,
      b: m.b,
      sa: m.scoreA,
      sb: m.scoreB,
      ...(m.pointsToWin && m.pointsToWin !== t.pointsToWin ? { p: m.pointsToWin } : {}),
    })),
  };
}

/** The tournament's matches as game records (finished and on court), for the session-style report. */
export function tournamentGames(t: Tournament): GameRecord[] {
  return tournamentMatches(t)
    .filter((m) => m.status !== 'scheduled')
    .map((m) => ({
      sessionId: t.id,
      date: t.date,
      number: m.order,
      teamA: m.a,
      teamB: m.b,
      scoreA: m.scoreA,
      scoreB: m.scoreB,
      status: m.status === 'live' ? 'live' : m.scoreA === m.scoreB ? 'unfinished' : 'completed',
      ...(m.pointsToWin && m.pointsToWin !== t.pointsToWin ? { pointsToWin: m.pointsToWin } : {}),
    }));
}

/** The same report a session gets (MVP, standings, partnerships, takeaways, match log), for a tournament. */
export function tournamentReport(t: Tournament, nameOf: (id: PlayerId) => string): SessionReport {
  return buildReport({
    kind: 'tournament',
    title: t.name,
    date: t.date,
    pointsToWin: t.pointsToWin,
    games: tournamentGames(t),
    nameOf,
    sides: [teamName(t, 'a'), teamName(t, 'b')],
  });
}

/** A match's own page (the live scorer while it's on court, its summary once finished), by schedule number. */
export function matchPath(t: Pick<Tournament, 'id' | 'matches'>, order: number): string | null {
  const m = Object.values(t.matches).find((x) => x.order === order);
  return m ? `/tournaments/${t.id}/matches/${m.id}` : null;
}
