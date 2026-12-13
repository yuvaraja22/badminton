import { arrayUnion, deleteField, doc, runTransaction, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { matchCode } from '../../format';
import { newId } from '../../ids';
import {
  checkMatch,
  clampCourts,
  cleanCourtNames,
  fillScheduleTimes,
  maxPointsFor,
  nextWaveTime,
  planDetailsUpdate,
  planMoveMatch,
  planTimeShift,
  scoresOf,
  tournamentMatches,
  validateMatchStart,
  type TimeShiftScope,
} from '../../engine/tournament';
import type { GeneratedMatch } from '../../engine/autoMatches';
import { DEFAULT_TEAM_COLORS } from '../../teamColors';
import { toast } from '../../toast';
import type { EditEntry, MatchKind, PlayerId, ScorerInfo, ServeSide, TeamKey, Tournament, TournamentMatch, TournamentTeam } from '../../types';
import { toTournament } from '../convert';
import { describe, editEntry, editor, groupRefs, run, tracked, under } from './core';
import { cleanupAuctionSealedBids } from './auctions';

export type { TimeShiftScope };

class ConflictError extends Error {}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isNetworkUnavailable(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === 'unavailable' || code === 'failed-precondition';
}

function saveTournament(id: string, fields: Record<string, unknown>, what: string, edits: EditEntry[] = []) {
  const { tournaments } = groupRefs();
  run(updateDoc(doc(tournaments, id), { ...fields, ...(edits.length ? { edits: arrayUnion(...edits) } : {}), updatedAt: Date.now() }), what);
}

const scoreOf = (m: Pick<TournamentMatch, 'scoreA' | 'scoreB'>) => `${m.scoreA}–${m.scoreB}`;

/** A new tournament with two empty teams (blue vs orange). Returns its id. */
export function createTournament(input: { name: string; date: string; courts?: number; courtNames?: Record<string, string>; invited?: PlayerId[] }): string {
  const { tournaments } = groupRefs();
  const ref = doc(tournaments);
  const now = Date.now();
  const courts = clampCourts(input.courts ?? 1);
  const data: Omit<Tournament, 'id'> = {
    name: input.name.trim(),
    date: input.date,
    status: 'upcoming',
    courts,
    courtNames: cleanCourtNames(input.courtNames, courts),
    pointsToWin: 21,
    maxPoints: 30,
    teams: {
      a: { name: null, color: DEFAULT_TEAM_COLORS.a, players: [] },
      b: { name: null, color: DEFAULT_TEAM_COLORS.b, players: [] },
    },
    schedule: { start: null, minutes: 15 },
    matches: {},
    invited: input.invited ?? [],
    edits: [],
    createdAt: now,
    updatedAt: now,
  };
  run(setDoc(ref, data), 'Creating the tournament');
  return ref.id;
}

export function updateTournament(id: string, patch: Partial<Pick<Tournament, 'name' | 'date' | 'status'>>) {
  const edits = patch.status === 'completed' ? [editEntry(null, 'Finished the tournament')] : patch.status ? [editEntry(null, 'Reopened the tournament')] : [];
  saveTournament(id, patch, 'Saving the tournament', edits);
}

function buildDetailsFields(fresh: Tournament, patch: { name: string; date: string; courts: number; courtNames?: Record<string, string> }) {
  const plan = planDetailsUpdate(fresh, patch);
  if (!plan.ok) throw new ConflictError(plan.message);
  const fields: Record<string, unknown> = {
    name: patch.name.trim(),
    date: patch.date,
    courts: plan.courts,
    courtNames: plan.courtNames,
  };
  for (const [mid, newCourt] of Object.entries(plan.reassigned)) {
    fields[`matches.${mid}.court`] = newCourt;
  }
  const edits = plan.courts !== fresh.courts ? [editEntry(null, `Changed to ${plan.courts} court${plan.courts === 1 ? '' : 's'}`)] : [];
  return { fields, edits };
}

/**
 * Update name, date, court count, and custom court labels. Uses a transaction when online and
 * reducing courts so a live match started concurrently on a removed court is never orphaned;
 * falls back cleanly to offline-queued writes when offline.
 */
export async function updateTournamentDetails(
  t: Tournament,
  patch: { name: string; date: string; courts: number; courtNames?: Record<string, string> },
): Promise<boolean> {
  const shrinking = clampCourts(patch.courts) < t.courts;
  if (!shrinking || isOffline()) {
    try {
      const { fields, edits } = buildDetailsFields(t, patch);
      saveTournament(t.id, fields, 'Saving the tournament', edits);
      return true;
    } catch (e) {
      toast(e instanceof ConflictError ? e.message : `Saving the tournament failed: ${describe(e)}`, 'error');
      return false;
    }
  }
  const { tournaments } = groupRefs();
  const ref = doc(tournaments, t.id);
  try {
    await tracked(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new ConflictError('Tournament not found.');
        const fresh = toTournament(snap.id, snap.data());
        const { fields, edits } = buildDetailsFields(fresh, patch);
        tx.update(ref, { ...fields, ...(edits.length ? { edits: arrayUnion(...edits) } : {}), updatedAt: Date.now() });
      }),
    );
    return true;
  } catch (e) {
    if (e instanceof ConflictError) {
      toast(e.message, 'error');
      return false;
    }
    if (isNetworkUnavailable(e)) {
      try {
        const { fields, edits } = buildDetailsFields(t, patch);
        saveTournament(t.id, fields, 'Saving the tournament', edits);
        return true;
      } catch (inner) {
        toast(inner instanceof ConflictError ? inner.message : `Saving the tournament failed: ${describe(inner)}`, 'error');
        return false;
      }
    }
    toast(`Saving the tournament failed: ${describe(e)}`, 'error');
    return false;
  }
}

/** Move the tournament to Recently deleted (Admin page) for 30 days; it leaves the stats straight away. */
export function deleteTournament(t: Tournament) {
  const refs = groupRefs();
  const { id, ...data } = t;
  const batch = writeBatch(db);
  batch.set(doc(refs.trash, id), { kind: 'tournament', title: t.name, date: t.date, data, deletedAt: Date.now(), deletedBy: editor().name });
  batch.delete(doc(refs.tournaments, id));
  batch.delete(doc(refs.auctions, id));
  run(
    batch.commit().then(() => cleanupAuctionSealedBids(id, refs.target).catch(() => {})),
    'Deleting the tournament',
  );
}

/** Both teams (names, colours, players; the common player is in both lists) in one write. */
export function saveTeams(id: string, teams: Record<TeamKey, TournamentTeam>) {
  saveTournament(id, { teams }, 'Saving the teams');
}

function newMatch(input: { kind: MatchKind; a: PlayerId[]; b: PlayerId[]; time: string | null; court?: number }, order: number): TournamentMatch {
  return {
    id: newId(),
    order,
    court: clampCourts(input.court ?? 1),
    kind: input.kind,
    a: input.a,
    b: input.b,
    time: input.time,
    status: 'scheduled',
    scoreA: 0,
    scoreB: 0,
    log: '',
    typedPoints: 0,
    scorer: null,
    pointsToWin: null,
    maxPoints: null,
    firstServe: null,
    startedAt: null,
    completedAt: null,
  };
}

export function addTournamentMatch(t: Tournament, input: { kind: MatchKind; a: PlayerId[]; b: PlayerId[]; time: string | null; court?: number }): string {
  const match = newMatch(input, Math.max(0, ...Object.values(t.matches).map((m) => m.order)) + 1);
  saveTournament(t.id, { [`matches.${match.id}`]: match }, 'Adding the match');
  return match.id;
}

/**
 * Add a whole list of matches (from "Create matches"), after the current ones or in place of the
 * ones not played yet. Times continue wave-by-wave from the schedule's start time, when there is one.
 */
export function addGeneratedMatches(t: Tournament, list: GeneratedMatch[], replaceUnplayed: boolean) {
  const valid = list.filter((g) => checkMatch(t, g.kind, g.a, g.b) === null);
  if (!valid.length) return;
  const fields: Record<string, unknown> = {};
  const kept = tournamentMatches(t).filter((m) => !replaceUnplayed || m.status !== 'scheduled');
  if (replaceUnplayed) {
    for (const m of tournamentMatches(t)) if (m.status === 'scheduled') fields[`matches.${m.id}`] = deleteField();
    // Close any gaps the removed matches leave in the order.
    kept.forEach((m, i) => {
      if (m.order !== i + 1) fields[`matches.${m.id}.order`] = i + 1;
    });
  }
  const start = nextWaveTime({ ...t, matches: Object.fromEntries(kept.map((m) => [m.id, m])) });
  const times = start
    ? fillScheduleTimes(
        start,
        t.schedule.minutes,
        valid.map((g) => ({ court: clampCourts(g.court ?? 1), a: g.a, b: g.b })),
        t.courts,
      )
    : valid.map(() => null);
  valid.forEach((g, i) => {
    const m = newMatch({ kind: g.kind, a: g.a, b: g.b, time: times[i], court: g.court ?? 1 }, kept.length + i + 1);
    fields[`matches.${m.id}`] = m;
  });
  const what = `Created ${valid.length} match${valid.length === 1 ? '' : 'es'}${replaceUnplayed ? ' (replacing the ones not played yet)' : ''}`;
  saveTournament(t.id, fields, 'Creating the matches', [editEntry(null, what)]);
}

export function editTournamentMatch(t: Tournament, matchId: string, patch: Partial<Pick<TournamentMatch, 'kind' | 'a' | 'b' | 'time' | 'court'>>) {
  const m = t.matches[matchId];
  const players = m && (patch.a || patch.b) && ((patch.a ?? m.a).join() !== m.a.join() || (patch.b ?? m.b).join() !== m.b.join());
  const normalized = patch.court !== undefined ? { ...patch, court: clampCourts(patch.court) } : patch;
  saveTournament(t.id, under(`matches.${matchId}`, normalized), 'Saving the match', players && m.status !== 'scheduled' ? [editEntry(m.order, `${matchCode(m.order)}: players changed`)] : []);
}

/** Remove a match and close the gap in the order. */
export function deleteTournamentMatch(t: Tournament, matchId: string) {
  const target = t.matches[matchId];
  if (!target) return;
  const fields: Record<string, unknown> = { [`matches.${matchId}`]: deleteField() };
  for (const m of Object.values(t.matches)) if (m.order > target.order) fields[`matches.${m.id}.order`] = m.order - 1;
  const what = `Deleted ${matchCode(target.order)}${target.status === 'completed' ? ` (${scoreOf(target)})` : ''}`;
  saveTournament(t.id, fields, 'Deleting the match', [editEntry(target.order, what)]);
}

/**
 * Swap a match with the one before (-1) or after (+1).
 * In the unified schedule (`withinCourt` omitted), slots keep their order, time and court,
 * aborting cleanly if swapping courts would move an actively live match.
 * When filtered to a single court, swaps only within that court's matches.
 */
export function moveTournamentMatch(t: Tournament, matchId: string, dir: -1 | 1, withinCourt?: number): boolean {
  const plan = planMoveMatch(t, matchId, dir, withinCourt);
  if (!plan.ok) {
    if (plan.reason) toast(plan.reason, 'error');
    return false;
  }
  saveTournament(t.id, plan.fields, 'Moving the match');
  return true;
}

/** Set one match's time, optionally moving later matches on the same court or across all courts by the same amount. */
export function setTournamentMatchTime(t: Tournament, matchId: string, time: string | null, shift: TimeShiftScope = 'none') {
  const updates = planTimeShift(t, matchId, time, shift);
  const fields: Record<string, unknown> = {};
  for (const [id, next] of Object.entries(updates)) fields[`matches.${id}.time`] = next;
  if (Object.keys(fields).length > 0) saveTournament(t.id, fields, 'Saving the time');
}

/** Every match's time from a start time, `minutes` apart per wave, in schedule order. */
export function fillTournamentTimes(t: Tournament, start: string, minutes: number) {
  const list = tournamentMatches(t);
  const times = fillScheduleTimes(start, minutes, list, t.courts);
  const fields: Record<string, unknown> = { schedule: { start, minutes } };
  list.forEach((m, i) => (fields[`matches.${m.id}.time`] = times[i]));
  saveTournament(t.id, fields, 'Filling in the times');
}

function buildStartFields(fresh: Tournament, matchId: string, scorer: ScorerInfo, court: number, now: number) {
  return {
    ...under(`matches.${matchId}`, {
      status: 'live',
      startedAt: now,
      completedAt: null,
      scorer: { ...scorer, at: now },
      court: clampCourts(court),
    }),
    ...(fresh.status === 'upcoming' ? { status: 'live' } : {}),
  };
}

/**
 * Put a scheduled match on court. Uses a Firestore transaction when online so two admins can never
 * start two matches on the same court or double-book a live player; falls back cleanly when offline.
 * Resolves to `true` when started, `false` when blocked or failed.
 */
export async function startTournamentMatch(
  t: Tournament,
  matchId: string,
  scorer: ScorerInfo,
  court?: number,
  nameOf: (id: PlayerId) => string = (id) => id,
): Promise<boolean> {
  const fallback = (): boolean => {
    const check = validateMatchStart(t, matchId, court, 'start', nameOf);
    if (!check.ok) {
      toast(check.message, 'error');
      return false;
    }
    saveTournament(t.id, buildStartFields(t, matchId, scorer, check.court, Date.now()), 'Starting the match');
    return true;
  };

  if (isOffline()) return fallback();
  const ref = doc(groupRefs().tournaments, t.id);
  try {
    await tracked(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new ConflictError('Tournament not found.');
        const fresh = toTournament(snap.id, snap.data());
        const check = validateMatchStart(fresh, matchId, court, 'start', nameOf);
        if (!check.ok) throw new ConflictError(check.message);
        const now = Date.now();
        tx.update(ref, { ...buildStartFields(fresh, matchId, scorer, check.court, now), updatedAt: now });
      }),
    );
    return true;
  } catch (e) {
    if (e instanceof ConflictError) {
      toast(e.message, 'error');
      return false;
    }
    if (isNetworkUnavailable(e)) return fallback();
    toast(`Starting the match failed: ${describe(e)}`, 'error');
    return false;
  }
}

/** Save the point-by-point log after a point or an undo; the scores follow from it. */
export function scoreTournamentMatch(t: Tournament, matchId: string, log: string, scorer: ScorerInfo) {
  const { a, b } = scoresOf(log);
  saveTournament(t.id, under(`matches.${matchId}`, { log, scoreA: a, scoreB: b, scorer: { ...scorer, at: Date.now() } }), 'Saving the score');
}

/** Score on this phone from now on (the other phone sees who took over). */
export function claimTournamentScorer(t: Tournament, matchId: string, scorer: ScorerInfo) {
  saveTournament(t.id, { [`matches.${matchId}.scorer`]: { ...scorer, at: Date.now() } }, 'Taking over the scoring');
}

/** Who serves first (for the serve indicator), or null to clear it. */
export function setTournamentFirstServe(t: Tournament, matchId: string, side: ServeSide | null) {
  saveTournament(t.id, { [`matches.${matchId}.firstServe`]: side }, 'Saving who serves');
}

export function finishTournamentMatch(t: Tournament, matchId: string) {
  const m = t.matches[matchId];
  const by = m?.scorer?.name;
  saveTournament(
    t.id,
    under(`matches.${matchId}`, { status: 'completed', completedAt: Date.now(), scorer: null }),
    'Finishing the match',
    m ? [editEntry(m.order, `${matchCode(m.order)} result: ${scoreOf(m)} (scored live${by ? ` by ${by}` : ''})`)] : [],
  );
}

function buildResumeFields(m: TournamentMatch, scorer: ScorerInfo, court: number, now: number) {
  const log = m.log || 'A'.repeat(m.scoreA) + 'B'.repeat(m.scoreB);
  // A made-up log isn't real point-by-point play: the rally stats leave this match out.
  const typedPoints = m.log ? m.typedPoints : log.length;
  return {
    fields: under(`matches.${m.id}`, {
      status: 'live',
      completedAt: null,
      log,
      typedPoints,
      scorer: { ...scorer, at: now },
      court: clampCourts(court),
    }),
    edit: editEntry(m.order, `${matchCode(m.order)} reopened for scoring (was ${scoreOf(m)})`),
  };
}

/**
 * Carry on scoring a finished match (e.g. a point was missed). A typed-in score gets a log to build on.
 * Uses a Firestore transaction when online to prevent concurrent court/player conflicts; falls back offline.
 */
export async function resumeTournamentMatch(
  t: Tournament,
  matchId: string,
  scorer: ScorerInfo,
  court?: number,
  nameOf: (id: PlayerId) => string = (id) => id,
): Promise<boolean> {
  const fallback = (): boolean => {
    const check = validateMatchStart(t, matchId, court, 'reopen', nameOf);
    if (!check.ok) {
      toast(check.message, 'error');
      return false;
    }
    const { fields, edit } = buildResumeFields(check.match, scorer, check.court, Date.now());
    saveTournament(t.id, fields, 'Reopening the match', [edit]);
    return true;
  };

  if (isOffline()) return fallback();
  const ref = doc(groupRefs().tournaments, t.id);
  try {
    await tracked(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new ConflictError('Tournament not found.');
        const fresh = toTournament(snap.id, snap.data());
        const check = validateMatchStart(fresh, matchId, court, 'reopen', nameOf);
        if (!check.ok) throw new ConflictError(check.message);
        const now = Date.now();
        const { fields, edit } = buildResumeFields(check.match, scorer, check.court, now);
        tx.update(ref, { ...fields, edits: arrayUnion(edit), updatedAt: now });
      }),
    );
    return true;
  } catch (e) {
    if (e instanceof ConflictError) {
      toast(e.message, 'error');
      return false;
    }
    if (isNetworkUnavailable(e)) return fallback();
    toast(`Reopening the match failed: ${describe(e)}`, 'error');
    return false;
  }
}

/** A match's target and cap fields: cleared (back to the tournament's 21) or e.g. 15 → 21, 10 → 14. */
function targetFields(t: Tournament, pointsToWin: number): { pointsToWin: number | null; maxPoints: number | null } {
  return pointsToWin === t.pointsToWin ? { pointsToWin: null, maxPoints: null } : { pointsToWin, maxPoints: maxPointsFor(pointsToWin) };
}

/** Play this match to a different target (e.g. cut to 15 or 10 when time is short). */
export function setMatchTarget(t: Tournament, matchId: string, pointsToWin: number) {
  saveTournament(t.id, under(`matches.${matchId}`, targetFields(t, pointsToWin)), 'Changing the target');
}

/** Type in a final score (a match scored on paper, or a correction), and the target it was played to. */
export function setTournamentMatchScore(t: Tournament, matchId: string, scoreA: number, scoreB: number, pointsToWin = t.pointsToWin) {
  const now = Date.now();
  const m = t.matches[matchId];
  const code = m ? matchCode(m.order) : 'A match';
  const what = m?.status === 'completed' ? `${code}: ${scoreOf(m)} → ${scoreA}–${scoreB}` : `${code} result: ${scoreA}–${scoreB} (typed in)`;
  saveTournament(
    t.id,
    {
      ...under(`matches.${matchId}`, {
        status: 'completed',
        scoreA,
        scoreB,
        log: '',
        typedPoints: 0,
        scorer: null,
        startedAt: m?.startedAt ?? now,
        completedAt: now,
        ...targetFields(t, pointsToWin),
      }),
      ...(t.status === 'upcoming' ? { status: 'live' } : {}),
    },
    'Saving the score',
    m ? [editEntry(m.order, what)] : [],
  );
}

/** Back to not played: clears the score. */
export function resetTournamentMatch(t: Tournament, matchId: string) {
  const m = t.matches[matchId];
  saveTournament(
    t.id,
    under(`matches.${matchId}`, { status: 'scheduled', scoreA: 0, scoreB: 0, log: '', typedPoints: 0, scorer: null, firstServe: null, startedAt: null, completedAt: null }),
    'Resetting the match',
    m && m.status !== 'scheduled' ? [editEntry(m.order, `${matchCode(m.order)} reset to not played (was ${scoreOf(m)})`)] : [],
  );
}
