import { describe, expect, it } from 'vitest';
import { generateMatches, mixIn, pairOrder, type GeneratedMatch } from './autoMatches';

const A = ['A1', 'A2', 'A3', 'A4'];
const B = ['B1', 'B2', 'B3', 'B4'];
const label = (m: GeneratedMatch) => `${m.a.join('&')} v ${m.b.join('&')}`;

describe('doubles pairs by rank', () => {
  it('opens with the top pair, then #1 with #3, then keeps everyone even', () => {
    // The order agreed for four players a side.
    expect(pairOrder(4, 6)).toEqual([
      [0, 1],
      [0, 2],
      [1, 3],
      [2, 3],
      [0, 3],
      [1, 2],
    ]);
  });

  it('never lets anyone get two games ahead once the opening is done', () => {
    for (const n of [3, 4, 5, 6, 7]) {
      const games = new Array(n).fill(0);
      pairOrder(n, n * 3).forEach(([i, j], k) => {
        games[i] += 1;
        games[j] += 1;
        if (k >= 2) expect(Math.max(...games) - Math.min(...games)).toBeLessThanOrEqual(2);
      });
    }
  });

  it('uses every pair once before repeating any', () => {
    const pairs = pairOrder(5, 10).map(([i, j]) => `${i}-${j}`);
    expect(new Set(pairs).size).toBe(10);
    expect(pairOrder(3, 4)).toEqual([
      [0, 1],
      [0, 2],
      [1, 2],
      [0, 1],
    ]);
  });

  it('copes with tiny teams', () => {
    expect(pairOrder(1, 3)).toEqual([]);
    expect(pairOrder(2, 2)).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });
});

describe('the whole list', () => {
  it('matches the same ranks on both sides and mixes singles in', () => {
    const list = generateMatches(A, B, 4, 4);
    expect(list.map(label)).toEqual([
      'A1&A2 v B1&B2',
      'A4 v B4',
      'A1&A3 v B1&B3',
      'A3 v B3',
      'A2&A4 v B2&B4',
      'A1 v B1',
      'A3&A4 v B3&B4',
      'A2 v B2',
    ]);
    // Everyone plays 3 (two doubles, one singles). M02 and M03 between them use all eight players, so
    // one singles has to follow a doubles its players were in: A3 and B3 (M03, M04) are the only repeat.
    const games = new Map<string, number>();
    const twice: string[] = [];
    list.forEach((m, i) => {
      for (const p of [...m.a, ...m.b]) games.set(p, (games.get(p) ?? 0) + 1);
      if (i > 0) twice.push(...[...m.a, ...m.b].filter((p) => [...list[i - 1].a, ...list[i - 1].b].includes(p)));
    });
    expect(new Set(games.values())).toEqual(new Set([3]));
    expect(twice).toEqual(['A3', 'B3']);
  });

  it('puts all doubles first when there are no singles, and singles alone when there are no doubles', () => {
    expect(generateMatches(A, B, 2, 0).map(label)).toEqual(['A1&A2 v B1&B2', 'A1&A3 v B1&B3']);
    expect(generateMatches(A, B, 0, 3).map(label)).toEqual(['A1 v B1', 'A2 v B2', 'A3 v B3']);
  });

  it('shifts singles by one in a second round', () => {
    expect(generateMatches(['A1', 'A2'], ['B1', 'B2'], 0, 4).map(label)).toEqual(['A1 v B1', 'A2 v B2', 'A1 v B2', 'A2 v B1']);
  });

  it('never puts a player who is on both teams on both sides of one match', () => {
    const list = generateMatches(['A1', 'X', 'A3'], ['X', 'B2', 'B3'], 3, 3);
    for (const m of list) expect(m.a.some((p) => m.b.includes(p))).toBe(false);
  });

  it('handles teams of different sizes', () => {
    const list = generateMatches(['A1', 'A2', 'A3', 'A4', 'A5'], ['B1', 'B2', 'B3'], 3, 3);
    expect(list).toHaveLength(6);
    expect(list[0]).toEqual({ kind: 'doubles', a: ['A1', 'A2'], b: ['B1', 'B2'] });
  });
});

describe('mixing singles in', () => {
  it('places singles where the fewest players play twice in a row, closest to rank order on a tie', () => {
    const d: GeneratedMatch[] = [
      { kind: 'doubles', a: ['A1', 'A2'], b: ['B1', 'B2'] },
      { kind: 'doubles', a: ['A1', 'A3'], b: ['B1', 'B3'] },
    ];
    const s: GeneratedMatch[] = [
      { kind: 'singles', a: ['A1'], b: ['B1'] },
      { kind: 'singles', a: ['A3'], b: ['B3'] },
      { kind: 'singles', a: ['A4'], b: ['B4'] },
    ];
    // Only A4 v B4 avoids both doubles, but putting it first still leaves one clash later; this way
    // A3 and B3 play twice in a row (the least possible), and the singles stay nearest rank order.
    expect(mixIn(d, s).map(label)).toEqual(['A1&A2 v B1&B2', 'A3 v B3', 'A1&A3 v B1&B3', 'A4 v B4', 'A1 v B1']);
  });
});

/** Group generated multi-court matches into waves by court reset (court === 1 starts a new wave). */
function toWaves(list: GeneratedMatch[]): GeneratedMatch[][] {
  const waves: GeneratedMatch[][] = [];
  for (const m of list) {
    if (waves.length === 0 || (m.court ?? 1) === 1) waves.push([m]);
    else waves[waves.length - 1].push(m);
  }
  return waves;
}

function assertConflictFreeWaves(list: GeneratedMatch[], courts: number) {
  const waves = toWaves(list);
  for (const wave of waves) {
    expect(wave.length).toBeLessThanOrEqual(courts);
    const seenPlayers = new Set<string>();
    const seenCourts = new Set<number>();
    for (const m of wave) {
      const court = m.court ?? 1;
      expect(court).toBeGreaterThanOrEqual(1);
      expect(court).toBeLessThanOrEqual(courts);
      expect(seenCourts.has(court)).toBe(false);
      seenCourts.add(court);
      for (const p of [...m.a, ...m.b]) {
        expect(seenPlayers.has(p), `player ${p} double-booked in wave`).toBe(false);
        seenPlayers.add(p);
      }
    }
  }
  return waves;
}

describe('multi-court parallel waves', () => {
  it('runs disjoint doubles simultaneously on 2 courts (4 players per side)', () => {
    const list = generateMatches(A, B, 4, 0, 2);
    expect(list).toHaveLength(4);
    expect(label(list[0])).toBe('A1&A2 v B1&B2');
    expect(list[0].court).toBe(1);
    const waves = assertConflictFreeWaves(list, 2);
    expect(waves.map((w) => w.length)).toEqual([2, 2]);
  });

  it('packs 4 doubles + 4 singles across 2 courts into 4 full conflict-free waves', () => {
    const list = generateMatches(A, B, 4, 4, 2);
    expect(list).toHaveLength(8);
    expect(label(list[0])).toBe('A1&A2 v B1&B2');
    const waves = assertConflictFreeWaves(list, 2);
    expect(waves.map((w) => w.length)).toEqual([2, 2, 2, 2]);
    // Everyone still plays exactly 3 matches.
    const games = new Map<string, number>();
    for (const m of list) for (const p of [...m.a, ...m.b]) games.set(p, (games.get(p) ?? 0) + 1);
    expect(new Set(games.values())).toEqual(new Set([3]));
  });

  it('pairs doubles with singles on 2 courts when teams only have 3 players each', () => {
    const list = generateMatches(['A1', 'A2', 'A3'], ['B1', 'B2', 'B3'], 3, 3, 2);
    expect(list).toHaveLength(6);
    const waves = assertConflictFreeWaves(list, 2);
    // All 3 waves fill both courts (1 doubles + 1 singles each)!
    expect(waves.map((w) => w.length)).toEqual([2, 2, 2]);
  });

  it('leaves the second court idle when only clashing doubles remain (3 players, all doubles)', () => {
    const list = generateMatches(['A1', 'A2', 'A3'], ['B1', 'B2', 'B3'], 3, 0, 2);
    const waves = assertConflictFreeWaves(list, 2);
    expect(waves.map((w) => w.length)).toEqual([1, 1, 1]);
  });

  it('fills 3 courts in parallel for 6 players per side', () => {
    const teamA = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'];
    const teamB = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
    const list = generateMatches(teamA, teamB, 6, 3, 3);
    expect(list).toHaveLength(9);
    const waves = assertConflictFreeWaves(list, 3);
    expect(waves.map((w) => w.length)).toEqual([3, 3, 3]);
  });

  it('never double-books a common player across sides or across simultaneous courts', () => {
    const list = generateMatches(['A1', 'A2', 'A3', 'X'], ['X', 'B2', 'B3', 'B4'], 4, 4, 2);
    expect(list).toHaveLength(8);
    for (const m of list) expect(m.a.some((p) => m.b.includes(p))).toBe(false);
    assertConflictFreeWaves(list, 2);
  });

  it('handles large multi-court schedules cleanly with zero wave conflicts', () => {
    const teamA = Array.from({ length: 8 }, (_, i) => `A${i + 1}`);
    const teamB = Array.from({ length: 8 }, (_, i) => `B${i + 1}`);
    const list = generateMatches(teamA, teamB, 20, 20, 4);
    expect(list).toHaveLength(40);
    const waves = assertConflictFreeWaves(list, 4);
    expect(waves.length).toBeLessThanOrEqual(12);
  });

  it('cycles fairly through unequal teams in singles without repeating the same opponent', () => {
    expect(generateMatches(['A1'], ['B1', 'B2'], 0, 2, 2).map(label)).toEqual(['A1 v B1', 'A1 v B2']);
    const uneven = generateMatches(['A1', 'A2'], ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'], 0, 6, 2);
    expect(new Set(uneven.flatMap((m) => m.b))).toEqual(new Set(['B1', 'B2', 'B3', 'B4', 'B5', 'B6']));
    assertConflictFreeWaves(uneven, 2);
  });

  it('never generates self-play matches when tiny teams share a common player', () => {
    expect(generateMatches(['A1', 'X'], ['X', 'B2'], 2, 0, 2)).toEqual([]);
    expect(generateMatches(['X'], ['X'], 0, 2, 2)).toEqual([]);
    const singles = generateMatches(['A1', 'X'], ['X', 'B2'], 0, 2, 2);
    expect(singles.length).toBeGreaterThan(0);
    for (const m of singles) expect(m.a.some((p) => m.b.includes(p))).toBe(false);
    assertConflictFreeWaves(singles, 2);
  });
});
