import { describe, expect, it } from 'vitest';
import { toTournament } from '../data/convert';
import { tournament } from './fixtures/tournament';
import {
  addMinutes,
  addPoint,
  backToBack,
  backToBackDetails,
  checkMatch,
  checkStartMatch,
  clampCourts,
  courtLabel,
  courtNumbers,
  fillScheduleTimes,
  fillTimes,
  freeCourts,
  gameState,
  isMultiCourt,
  liveMatches,
  liveMatchOnCourt,
  livePlayerConflicts,
  maxPointsFor,
  minutesBetween,
  nextReadyMatch,
  nextSlot,
  nextTime,
  nextWaveTime,
  planDetailsUpdate,
  planMoveMatch,
  planTimeShift,
  playerRecords,
  playerTeam,
  rallyState,
  rulesFor,
  scheduledOverlaps,
  scheduleWaves,
  scoresOf,
  startConflictMessage,
  teamScore,
  tournamentHistory,
  undoPoint,
  validateMatchStart,
  validFinalScore,
} from './tournament';

describe('scoring a game to 21 (win by 2, capped at 30)', () => {
  it('knows when a game is over', () => {
    expect(gameState(21, 19)).toMatchObject({ over: true, winner: 'A' });
    expect(gameState(17, 21)).toMatchObject({ over: true, winner: 'B' });
    expect(gameState(21, 20)).toMatchObject({ over: false, winner: null, gamePoint: ['A'] });
    expect(gameState(22, 20)).toMatchObject({ over: true, winner: 'A' });
    expect(gameState(30, 29)).toMatchObject({ over: true, winner: 'A' });
  });

  it('calls game point, deuce and the golden point at 29–29', () => {
    expect(gameState(20, 15).gamePoint).toEqual(['A']);
    expect(gameState(20, 20)).toMatchObject({ deuce: true, gamePoint: [] });
    expect(gameState(29, 29)).toMatchObject({ deuce: true, gamePoint: ['A', 'B'] });
    expect(gameState(10, 4)).toMatchObject({ deuce: false, gamePoint: [] });
  });

  it('says to change ends when a side first reaches 11', () => {
    const tenFive = 'A'.repeat(10) + 'B'.repeat(5);
    expect(rallyState(tenFive + 'A').changeEnds).toBe(true);
    expect(rallyState(tenFive + 'AB').changeEnds).toBe(false); // 11–6: already changed
    expect(rallyState(tenFive + 'B').changeEnds).toBe(false); // 10–6
  });

  it('adds points, undoes them, and stops once the game is won', () => {
    let log = '';
    for (let i = 0; i < 21; i++) log = addPoint(log, 'B');
    expect(scoresOf(log)).toEqual({ a: 0, b: 21 });
    expect(addPoint(log, 'A')).toBe(log); // game over: no more points
    expect(scoresOf(undoPoint(log))).toEqual({ a: 0, b: 20 });
    expect(undoPoint('')).toBe('');
  });

  it('accepts typed-in scores only if a game could finish that way', () => {
    for (const [a, b] of [
      [21, 19],
      [21, 0],
      [24, 22],
      [30, 29],
      [30, 28],
      [15, 21],
    ]) {
      expect(validFinalScore(a, b), `${a}-${b}`).toBe(true);
    }
    for (const [a, b] of [
      [21, 20],
      [23, 19],
      [30, 25],
      [31, 29],
      [18, 15],
      [21, 21],
      [-1, 21],
      [21.5, 3],
    ]) {
      expect(validFinalScore(a, b), `${a}-${b}`).toBe(false);
    }
  });
});

describe('results', () => {
  const played = tournament([
    { kind: 'doubles', a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'], status: 'completed', scoreA: 21, scoreB: 17 },
    { kind: 'doubles', a: ['Anu', 'Vino'], b: ['Hardesh', 'Yuva'], status: 'completed', scoreA: 19, scoreB: 21 },
    { kind: 'singles', a: ['Vikram'], b: ['Vino'], status: 'completed', scoreA: 21, scoreB: 10 },
    { kind: 'singles', a: ['Anu'], b: ['Hardesh'], status: 'live', scoreA: 5, scoreB: 3 },
    { kind: 'doubles', a: ['Sridhar', 'Anu'], b: ['Shashwin', 'Hardesh'] },
  ]);

  it('counts matches won and points from finished matches only', () => {
    expect(teamScore(played)).toEqual({ won: { a: 2, b: 1 }, points: { a: 61, b: 48 }, played: 3, remaining: 2, leader: 'a' });
  });

  it('breaks a tie on matches with total points, and calls it level when those match too', () => {
    const tied = tournament([
      { a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'], status: 'completed', scoreA: 21, scoreB: 19 },
      { a: ['Anu', 'Vino'], b: ['Hardesh', 'Yuva'], status: 'completed', scoreA: 10, scoreB: 21 },
    ]);
    expect(teamScore(tied).leader).toBe('b'); // 1–1 on matches, 31–40 on points
    const level = tournament([
      { a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'], status: 'completed', scoreA: 21, scoreB: 19 },
      { a: ['Anu', 'Vino'], b: ['Hardesh', 'Yuva'], status: 'completed', scoreA: 19, scoreB: 21 },
    ]);
    expect(teamScore(level).leader).toBeNull();
    expect(teamScore(tournament()).leader).toBeNull();
  });

  it('credits the common player to whichever side they played for', () => {
    const lines = new Map(playerRecords(played).map((l) => [l.playerId, l]));
    expect(playerTeam(played, 'Vino')).toBe('both');
    // Lost for the first team (19–21), lost for the second team in singles (10–21).
    expect(lines.get('Vino')).toMatchObject({ team: 'both', played: 2, won: 0, lost: 2, pointsFor: 29, pointsAgainst: 42, doubles: 1, singles: 1 });
    expect(lines.get('Vikram')).toMatchObject({ team: 'a', played: 2, won: 2, lost: 0, doubles: 1, singles: 1 });
    // The live and scheduled matches count towards the schedule but not the record.
    expect(lines.get('Anu')).toMatchObject({ played: 1, won: 0, lost: 1, doubles: 2, singles: 1 });
    expect(playerRecords(played)[0].playerId).toBe('Vikram');
  });
});

describe('setting up matches', () => {
  const t = tournament([{ a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'] }]);

  it('checks the lineup', () => {
    expect(checkMatch(t, 'doubles', ['Vikram', 'Vino'], ['Yuva', 'Hardesh'])).toBeNull();
    expect(checkMatch(t, 'singles', ['Anu'], ['Vino'])).toBeNull(); // the common player can play for either team
    expect(checkMatch(t, 'doubles', ['Vikram'], ['Yuva', 'Hardesh'])).toMatch(/two players/);
    expect(checkMatch(t, 'singles', ['Vino'], ['Vino'])).toMatch(/both sides/);
    expect(checkMatch(t, 'singles', ['Yuva'], ['Hardesh'])).toMatch(/isn't on the first team/);
    expect(checkMatch(t, 'doubles', ['Anu', 'Anu'], ['Yuva', 'Hardesh'])).toMatch(/different/);
  });

  it('spots players who would play back to back', () => {
    expect(backToBack(t, 2, ['Vikram', 'Anu', 'Yuva', 'Hardesh'])).toEqual(['Vikram', 'Yuva']);
    expect(backToBack(t, 1, ['Vikram'])).toEqual([]);
  });
});

describe('times', () => {
  it('adds minutes and fills a schedule', () => {
    expect(addMinutes('19:45', 30)).toBe('20:15');
    expect(addMinutes('23:50', 15)).toBe('00:05');
    expect(addMinutes('07:00', -15)).toBe('06:45');
    expect(minutesBetween('19:00', '19:20')).toBe(20);
    expect(fillTimes('07:00', 15, 4)).toEqual(['07:00', '07:15', '07:30', '07:45']);
  });

  it('suggests the next match time after the last timed one', () => {
    expect(nextTime(tournament())).toBe('07:00');
    expect(nextTime(tournament([{ time: '07:00' }, { time: '07:20' }]))).toBe('07:35');
  });
});

describe('multiple courts', () => {
  it('clamps court counts and resolves custom or default labels', () => {
    expect(clampCourts(0)).toBe(1);
    expect(clampCourts(10)).toBe(6);
    expect(isMultiCourt({ courts: 1 })).toBe(false);
    expect(isMultiCourt({ courts: 2 })).toBe(true);
    expect(courtNumbers({ courts: 3 })).toEqual([1, 2, 3]);
    expect(courtLabel({ courtNames: { '1': 'Court 4', '2': '  ' } }, 1)).toBe('Court 4');
    expect(courtLabel({ courtNames: { '1': 'Court 4', '2': '  ' } }, 2)).toBe('Court 2');
  });

  it('defaults legacy Firestore tournament documents to 1 court', () => {
    const legacy = toTournament('legacy', {
      name: 'Old Cup',
      date: '2026-05-01',
      matches: { m1: { order: 1, kind: 'doubles', a: ['a'], b: ['b'] } },
    });
    expect(legacy.courts).toBe(1);
    expect(legacy.courtNames).toEqual({});
    expect(legacy.matches.m1.court).toBe(1);
  });

  it('tracks live matches per court, free courts, and Smart Start checks', () => {
    const t = tournament(
      [
        { id: 'm1', court: 1, status: 'live', a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'] },
        { id: 'm2', court: 2, status: 'scheduled', a: ['Anu'], b: ['Hardesh'] },
        { id: 'm3', court: 1, status: 'scheduled', a: ['Anu', 'Vino'], b: ['Hardesh', 'Shashwin'] },
        { id: 'm4', court: 1, status: 'scheduled', a: ['Anu'], b: ['Vino'] },
      ],
      { courts: 2 },
    );

    expect(liveMatches(t).map((m) => m.id)).toEqual(['m1']);
    expect(liveMatchOnCourt(t, 1)?.id).toBe('m1');
    expect(liveMatchOnCourt(t, 2)).toBeNull();
    expect(freeCourts(t)).toEqual([2]);

    // Assigned court (2) is free and players are free → direct start.
    expect(checkStartMatch(t, t.matches.m2)).toEqual({ ok: true, court: 2, reassigned: false, freeCourts: [2] });

    // Shashwin is currently live in m1 on Court 1 → hard-blocked.
    expect(livePlayerConflicts(t, ['Anu', 'Shashwin'])).toEqual([{ playerId: 'Shashwin', match: t.matches.m1 }]);
    expect(checkStartMatch(t, t.matches.m3)).toMatchObject({ ok: false, reason: 'players_busy' });

    // Assigned court (1) is busy, but Court 2 is free and players are free → Smart Start reassignment!
    expect(checkStartMatch(t, t.matches.m4)).toEqual({ ok: true, court: 2, reassigned: true, freeCourts: [2] });

    // When all courts are busy → blocked with all_courts_busy (or players_busy if a player is live).
    const full = { ...t, matches: { ...t.matches, m2: { ...t.matches.m2, status: 'live' as const } } };
    expect(freeCourts(full)).toEqual([]);
    expect(checkStartMatch(full, t.matches.m4)).toMatchObject({ ok: false, reason: 'players_busy' });
    const fullDisjoint = tournament(
      [
        { id: 'm1', court: 1, status: 'live', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, status: 'live', a: ['Sridhar'], b: ['Shashwin'] },
        { id: 'm3', court: 1, status: 'scheduled', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2 },
    );
    expect(checkStartMatch(fullDisjoint, fullDisjoint.matches.m3)).toMatchObject({ ok: false, reason: 'all_courts_busy' });
  });

  it('prefers the next ready match on the same court, skipping matches with busy players', () => {
    const t = tournament(
      [
        { id: 'm1', court: 1, status: 'completed', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, status: 'live', a: ['Sridhar'], b: ['Shashwin'] },
        // m3 is on Court 1, but Sridhar is busy on Court 2!
        { id: 'm3', court: 1, status: 'scheduled', a: ['Sridhar'], b: ['Hardesh'] },
        // m4 is on Court 2 (free players), m5 is on Court 1 (free players).
        { id: 'm4', court: 2, status: 'scheduled', a: ['Anu'], b: ['Hardesh'] },
        { id: 'm5', court: 1, status: 'scheduled', a: ['Vikram'], b: ['Vino'] },
      ],
      { courts: 2 },
    );
    // Finished m1 on Court 1 → skips m3 (Sridhar busy), prefers m5 (assigned to Court 1) over m4!
    expect(nextReadyMatch(t, 1)?.id).toBe('m5');
    // If Court 1 has no ready matches left, falls back to m4.
    const noC1Left = { ...t, matches: { ...t.matches, m5: { ...t.matches.m5, status: 'completed' as const } } };
    expect(nextReadyMatch(noC1Left, 1)?.id).toBe('m4');
  });

  it('groups waves, fills wave-aligned times, and suggests the next open court slot', () => {
    const matches = [
      { court: 1, a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'] },
      { court: 2, a: ['Anu'], b: ['Hardesh'] },
      { court: 1, a: ['Vikram', 'Anu'], b: ['Yuva', 'Hardesh'] },
      // Shares Vikram with the match before → must start a new wave even though Court 2 is open!
      { court: 2, a: ['Vikram'], b: ['Vino'] },
    ];
    expect(scheduleWaves(matches, 2).map((w) => w.length)).toEqual([2, 1, 1]);
    expect(fillScheduleTimes('07:00', 15, matches, 2)).toEqual(['07:00', '07:00', '07:15', '07:30']);

    const t1 = tournament([{ court: 1, time: '07:00', a: ['Vikram'], b: ['Yuva'] }], { courts: 2 });
    expect(nextSlot(t1)).toEqual({ court: 2, time: '07:00' });

    const t2 = tournament(
      [
        { court: 1, time: '07:00', a: ['Vikram'], b: ['Yuva'] },
        { court: 2, time: '07:00', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2 },
    );
    expect(nextSlot(t2)).toEqual({ court: 1, time: '07:15' });
  });

  it('detects scheduled overlaps across courts and wave-based back-to-back play', () => {
    const t = tournament(
      [
        { id: 'm1', court: 1, time: '07:00', a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'] },
        { id: 'm2', court: 2, time: '07:00', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2 },
    );

    // Candidate on Court 2 at 07:00 sharing Vikram with M01 (Court 1, 07:00) → overlap!
    const overlaps = scheduledOverlaps(t, { order: 3, court: 2, time: '07:00', players: ['Vikram', 'Vino'] });
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].match.id).toBe('m1');
    expect(overlaps[0].players).toEqual(['Vikram']);

    // Candidate at 07:15 → no overlap, but spots back-to-back players from the 07:00 wave!
    expect(scheduledOverlaps(t, { order: 3, court: 1, time: '07:15', players: ['Vikram', 'Anu'] })).toEqual([]);
    const b2b = backToBackDetails(t, 3, ['Vikram', 'Anu', 'Vino'], { court: 1, time: '07:15' });
    expect(b2b.players).toEqual(['Vikram', 'Anu']);
    expect(b2b.matches.map((m) => m.id)).toEqual(['m1', 'm2']);

    // Untimed 2-court schedule: M01 (C1) and candidate M02 (C2) in same wave → untimed overlap!
    const untimed = tournament([{ id: 'm1', court: 1, time: null, a: ['Vikram'], b: ['Yuva'] }], { courts: 2 });
    expect(scheduledOverlaps(untimed, { order: 2, court: 2, time: null, players: ['Vikram', 'Hardesh'] })[0]?.players).toEqual(['Vikram']);

    // Already-completed matches do not trigger stale overlap warnings on scheduled matches.
    const finished = tournament([{ id: 'm1', court: 1, time: '07:00', status: 'completed', a: ['Vikram'], b: ['Yuva'] }], { courts: 2 });
    expect(scheduledOverlaps(finished, { order: 2, court: 2, time: '07:05', players: ['Vikram', 'Hardesh'] })).toEqual([]);
  });

  it('handles staggered multi-court waves and midnight rollover accurately', () => {
    expect(minutesBetween('23:50', '00:05')).toBe(15);
    expect(minutesBetween('00:05', '23:50')).toBe(-15);

    // Staggered wave: C1 at 07:00 and C2 at 07:05 → candidate at 07:20 catches players from both!
    const staggered = tournament(
      [
        { id: 'm1', court: 1, time: '07:00', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, time: '07:05', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2 },
    );
    const stagB2b = backToBackDetails(staggered, 3, ['Vikram', 'Anu'], { court: 1, time: '07:20' });
    expect(stagB2b.players).toEqual(['Vikram', 'Anu']);
    expect(stagB2b.matches.map((m) => m.id)).toEqual(['m1', 'm2']);

    // Midnight wrap: 23:50 and 00:00 overlap across courts; 00:05 follows 23:50 back-to-back; nextWaveTime advances past 00:05.
    const late = tournament(
      [
        { id: 'm1', court: 1, time: '23:50', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, time: '00:05', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2, schedule: { start: '23:00', minutes: 15 } },
    );
    expect(scheduledOverlaps(late, { order: 3, court: 2, time: '00:00', players: ['Vikram', 'Vino'] })[0]?.match.id).toBe('m1');
    expect(backToBackDetails(late, 3, ['Vikram'], { court: 1, time: '00:05' }).players).toEqual(['Vikram']);
    expect(backToBackDetails(late, 3, ['Vikram', 'Anu'], { court: 1, time: '00:20' }).players).toEqual(['Anu']);
    expect(nextWaveTime(late)).toBe('00:20');

    // Out-of-order court times (Court 2 shifted ahead to 08:00 while Court 1 ends at 07:30): nextWaveTime uses max time (08:00 + 15).
    const shifted = tournament(
      [
        { id: 'm1', court: 2, time: '08:00', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 1, time: '07:30', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2 },
    );
    expect(nextWaveTime(shifted)).toBe('08:15');
  });

  it('formats conflict messages and validates fresh transactional starts', () => {
    const t = tournament(
      [
        { id: 'm1', court: 1, status: 'live', a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'] },
        { id: 'm2', court: 2, status: 'live', a: ['Anu'], b: ['Hardesh'] },
        { id: 'm3', court: 1, status: 'scheduled', a: ['Vikram', 'Anu'], b: ['Yuva', 'Hardesh'] },
      ],
      { courts: 2, courtNames: { '1': 'Court 4', '2': 'Court 7' } },
    );
    const check = checkStartMatch(t, t.matches.m3);
    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(startConflictMessage(t, check, (id) => id)).toContain('M01');
      expect(startConflictMessage(t, check, (id) => id)).toContain('M02');
    }

    const oneFree = tournament(
      [
        { id: 'm1', court: 1, status: 'live', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, status: 'scheduled', a: ['Anu'], b: ['Hardesh'] },
      ],
      { courts: 2, courtNames: { '1': 'Court 4', '2': 'Court 7' } },
    );
    // Asking for Court 1 (just claimed by another admin) fails fresh validation; Court 2 succeeds.
    expect(validateMatchStart(oneFree, 'm2', 1, 'start')).toEqual({
      ok: false,
      message: 'Court 4 is already playing M01. Pick another court.',
    });
    expect(validateMatchStart(oneFree, 'm2', 2, 'start')).toMatchObject({ ok: true, court: 2 });
    expect(validateMatchStart(oneFree, 'm1', 1, 'start')).toEqual({ ok: false, message: 'M01 is already on court.' });
  });

  it('plans court count shrinks safely without stranding live matches or colliding scheduled times', () => {
    const t = tournament(
      [
        { id: 'm1', court: 1, status: 'scheduled', time: '07:00', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', court: 2, status: 'scheduled', time: '07:15', a: ['Anu'], b: ['Hardesh'] },
        { id: 'm3', court: 3, status: 'scheduled', time: '07:00', a: ['Sridhar'], b: ['Shashwin'] },
        { id: 'm4', court: 3, status: 'completed', time: '06:45', a: ['Vikram'], b: ['Vino'] },
      ],
      { courts: 3, courtNames: { '1': 'North', '2': 'South', '3': 'East' } },
    );
    const plan = planDetailsUpdate(t, { courts: 2, courtNames: { '1': 'North', '2': 'South' } });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      // M03 (07:00) avoids colliding with M01 (Court 1, 07:00) and moves to Court 2 instead!
      expect(plan.reassigned).toEqual({ m3: 2 });
      // Historical custom name for completed Court 3 match is preserved.
      expect(plan.courtNames).toEqual({ '1': 'North', '2': 'South', '3': 'East' });
    }

    // Live match on Court 3 blocks shrinking to 2 courts.
    const withLive = tournament([{ id: 'm1', court: 3, status: 'live', a: ['Vikram'], b: ['Yuva'] }], { courts: 3 });
    expect(planDetailsUpdate(withLive, { courts: 2 })).toMatchObject({ ok: false });
  });

  it('plans safe match moves and court-scoped / midnight-aware time shifts', () => {
    const t = tournament(
      [
        { id: 'm1', order: 1, court: 1, status: 'live', time: '23:50', a: ['Vikram'], b: ['Yuva'] },
        { id: 'm2', order: 2, court: 2, status: 'scheduled', time: '23:50', a: ['Anu'], b: ['Hardesh'] },
        { id: 'm3', order: 3, court: 1, status: 'scheduled', time: '00:05', a: ['Sridhar'], b: ['Shashwin'] },
        { id: 'm4', order: 4, court: 2, status: 'scheduled', time: '00:05', a: ['Vikram'], b: ['Vino'] },
      ],
      { courts: 2 },
    );

    // Cross-court swap involving a live match is rejected cleanly (never half-applied).
    expect(planMoveMatch(t, 'm1', 1)).toMatchObject({ ok: false });
    // Two scheduled matches across courts swap order, time, and court cleanly.
    expect(planMoveMatch(t, 'm3', 1)).toEqual({
      ok: true,
      fields: {
        'matches.m3.order': 4,
        'matches.m4.order': 3,
        'matches.m3.time': '00:05',
        'matches.m4.time': '00:05',
        'matches.m3.court': 2,
        'matches.m4.court': 1,
      },
    });
    // Filtered within Court 2 swaps only Court 2 matches (order & time, keeping court).
    expect(planMoveMatch(t, 'm2', 1, 2)).toEqual({
      ok: true,
      fields: {
        'matches.m2.order': 4,
        'matches.m4.order': 2,
        'matches.m2.time': '00:05',
        'matches.m4.time': '23:50',
      },
    });

    // Shifting M02 from 23:50 → 00:05 (+15 min) on same court shifts only M04 (Court 2), not M03 (Court 1).
    expect(planTimeShift(t, 'm2', '00:05', 'court')).toEqual({ m2: '00:05', m4: '00:20' });
    // Shifting across all courts moves both M03 and M04 by +15 min.
    expect(planTimeShift(t, 'm2', '00:05', 'all')).toEqual({ m2: '00:05', m3: '00:20', m4: '00:20' });
    expect(planTimeShift(t, 'm2', '00:05', 'none')).toEqual({ m2: '00:05' });
  });
});

describe('other targets (a game cut to 15, or played to 10)', () => {
  it('caps a game at its target plus 40%: 21 → 30, 15 → 21, 11 → 16, 10 → 14', () => {
    expect([21, 15, 11, 10].map(maxPointsFor)).toEqual([30, 21, 16, 14]);
  });

  it("uses a match's own target when it has one", () => {
    const t = tournament();
    expect(rulesFor(t, { pointsToWin: null, maxPoints: null })).toEqual({ pointsToWin: 21, maxPoints: 30 });
    expect(rulesFor(t, { pointsToWin: 15, maxPoints: null })).toEqual({ pointsToWin: 15, maxPoints: 21 });
    expect(rulesFor(t, { pointsToWin: 10, maxPoints: 14 })).toEqual({ pointsToWin: 10, maxPoints: 14 });
  });

  it('ends a game to 10 at 10–8, goes to deuce at 9–9 and stops at the cap', () => {
    expect(gameState(10, 8, 10, 14)).toMatchObject({ over: true, winner: 'A' });
    expect(gameState(10, 9, 10, 14)).toMatchObject({ over: false, gamePoint: ['A'] });
    expect(gameState(9, 9, 10, 14)).toMatchObject({ deuce: true });
    expect(gameState(14, 13, 10, 14)).toMatchObject({ over: true, winner: 'A' });
    expect(validFinalScore(15, 12, 15, 21)).toBe(true);
    expect(validFinalScore(10, 4, 10, 14)).toBe(true);
    expect(validFinalScore(15, 12)).toBe(false); // not a game to 21
  });
});

describe('finished tournaments count in the stats', () => {
  const t = {
    ...tournament([
      { kind: 'doubles', a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'], status: 'completed', scoreA: 21, scoreB: 17 },
      { kind: 'singles', a: ['Anu'], b: ['Vino'], status: 'completed', scoreA: 12, scoreB: 15, pointsToWin: 15, maxPoints: 21 },
      { kind: 'doubles', a: ['Sridhar', 'Anu'], b: ['Hardesh', 'Yuva'], status: 'live', scoreA: 4, scoreB: 2 },
      { kind: 'singles', a: ['Vikram'], b: ['Hardesh'] },
    ]),
    status: 'completed' as const,
  };

  it('turns the finished matches into a history entry (singles and cut games included)', () => {
    const h = tournamentHistory(t)!;
    expect(h).toMatchObject({ kind: 'tournament', date: t.date, title: 'Cup', pointsToWin: 21 });
    expect(h.m).toEqual([
      { n: 1, a: ['Vikram', 'Sridhar'], b: ['Yuva', 'Shashwin'], sa: 21, sb: 17 },
      { n: 2, a: ['Anu'], b: ['Vino'], sa: 12, sb: 15, p: 15 },
    ]);
    expect(h.players.sort()).toEqual(['Anu', 'Shashwin', 'Sridhar', 'Vikram', 'Vino', 'Yuva']);
  });

  it('counts nothing until the tournament is finished', () => {
    expect(tournamentHistory({ ...t, status: 'live' })).toBeNull();
    expect(tournamentHistory({ ...tournament(), status: 'completed' })).toBeNull();
  });
});

