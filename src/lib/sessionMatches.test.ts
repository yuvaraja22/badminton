import { describe, expect, it } from 'vitest';
import { liveMatchOf, planSaveAndStartMatch, planStartMatch, prepareSavedMatch } from './sessionMatches';
import type { Lineup, Match, Session } from './types';

function makeMatch(patch: Partial<Match> = {}): Match {
  return {
    id: 'm5',
    number: 5,
    teamA: ['p1', 'p2'],
    teamB: ['p3', 'p4'],
    scoreA: null,
    scoreB: null,
    status: 'live',
    available: ['p1', 'p2', 'p3', 'p4', 'p5'],
    createdAt: 1000,
    completedAt: null,
    ...patch,
  };
}

function makeSession(matches: Match[] = []): Session {
  return {
    id: 's1',
    date: '2026-12-16',
    title: 'Dec 16',
    status: 'live',
    pointsToWin: 21,
    attendees: {
      p1: { level: 3, status: 'available', since: 0, catchUp: [], order: 0 },
      p2: { level: 3, status: 'available', since: 0, catchUp: [], order: 1 },
      p3: { level: 3, status: 'available', since: 0, catchUp: [], order: 2 },
      p4: { level: 3, status: 'available', since: 0, catchUp: [], order: 3 },
      p5: { level: 3, status: 'available', since: 0, catchUp: [], order: 4 },
      p6: { level: 3, status: 'resting', since: 2, catchUp: [], order: 5 },
    },
    matches: Object.fromEntries(matches.map((m) => [m.id, m])),
    nextPick: null,
    shuffle: 0,
    takeaways: null,
    playerIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
    edits: [],
  };
}

const nextLineup: Lineup = { teamA: ['p5', 'p2'], teamB: ['p1', 'p4'] };

describe('planStartMatch', () => {
  it('creates the next live match when no match is currently live', () => {
    const done = makeMatch({ id: 'm4', number: 4, status: 'completed', scoreA: 21, scoreB: 18 });
    const session = makeSession([done]);
    const res = planStartMatch(session, nextLineup, 'm5-new', { id: 'u1', name: 'Yuva' }, 5000);
    expect(res.created).toBe(true);
    expect(res.match).toMatchObject({
      id: 'm5-new',
      number: 5,
      teamA: nextLineup.teamA,
      teamB: nextLineup.teamB,
      scoreA: null,
      scoreB: null,
      status: 'live',
      scorer: { id: 'u1', name: 'Yuva', at: 5000 },
      createdAt: 5000,
      completedAt: null,
    });
    expect(res.match.available).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('does not create a duplicate live match if one is already on court', () => {
    const live = makeMatch({ id: 'm5-existing', number: 5, status: 'live' });
    const session = makeSession([live]);
    const res = planStartMatch(session, nextLineup, 'm5-dup', undefined, 6000);
    expect(res.created).toBe(false);
    expect(res.match.id).toBe('m5-existing');
  });
});

describe('planSaveAndStartMatch', () => {
  it('atomically plans both the finished match and the next live match', () => {
    const live = makeMatch({ id: 'm5', number: 5, status: 'live', scorer: { id: 'u1', name: 'Yuva', at: 2000 } });
    const session = makeSession([live]);
    const res = planSaveAndStartMatch(session, { ...live, scoreA: 21, scoreB: 15, status: 'completed' }, nextLineup, 'm6-new', 7000);
    expect(res.changed).toHaveLength(2);
    expect(res.changed[0]).toMatchObject({
      id: 'm5',
      status: 'completed',
      scoreA: 21,
      scoreB: 15,
      scorer: null,
      completedAt: 7000,
    });
    expect(res.started).toMatchObject({
      id: 'm6-new',
      number: 6,
      teamA: nextLineup.teamA,
      teamB: nextLineup.teamB,
      status: 'live',
      scoreA: null,
      scoreB: null,
      createdAt: 7000,
    });
    expect(res.change).toBe('M05 result: 21–15');
  });

  it('skips starting another match if a different live match is already on court', () => {
    const first = makeMatch({ id: 'm5-a', number: 5, status: 'live' });
    const second = makeMatch({ id: 'm5-b', number: 5, status: 'live' });
    const session = makeSession([first, second]);
    const res = planSaveAndStartMatch(session, { ...first, scoreA: 21, scoreB: 14, status: 'completed' }, nextLineup, 'm6-new', 8000);
    expect(res.changed).toHaveLength(1);
    expect(res.changed[0].id).toBe('m5-a');
    expect(res.started).toBeNull();
  });

  it('skips starting a new match if the saved match stays live or no next lineup is given', () => {
    const live = makeMatch({ id: 'm5', number: 5, status: 'live' });
    const session = makeSession([live]);
    expect(planSaveAndStartMatch(session, { ...live, scoreA: 10, scoreB: 8, status: 'live' }, nextLineup, 'm6', 9000).started).toBeNull();
    expect(planSaveAndStartMatch(session, { ...live, scoreA: 21, scoreB: 15, status: 'completed' }, null, 'm6', 9000).started).toBeNull();
  });
});

describe('prepareSavedMatch & liveMatchOf', () => {
  it('clears a stale live log when typed-in scores override it', () => {
    const live = makeMatch({ id: 'm5', log: 'AAB', typedPoints: 0, scoreA: 2, scoreB: 1 });
    const session = makeSession([live]);
    const { next } = prepareSavedMatch(session, { ...live, scoreA: 21, scoreB: 17, status: 'completed' }, 5000);
    expect(next.log).toBe('');
    expect(next.typedPoints).toBe(0);
    expect(next.scorer).toBeNull();
  });

  it('finds the lowest-numbered live match while respecting excludeId', () => {
    const m4 = makeMatch({ id: 'm4', number: 4, status: 'completed', scoreA: 21, scoreB: 10 });
    const m5 = makeMatch({ id: 'm5', number: 5, status: 'live' });
    const m6 = makeMatch({ id: 'm6', number: 6, status: 'live' });
    const session = makeSession([m6, m4, m5]);
    expect(liveMatchOf(session)?.id).toBe('m5');
    expect(liveMatchOf(session, 'm5')?.id).toBe('m6');
  });
});
