import type { MatchKind, PlayerId } from '../types';

/**
 * "Create matches" for a team tournament. Each team's players are ranked (best first) and matches pit
 * the same ranks against each other: A1 & A2 vs B1 & B2, A1 & A3 vs B1 & B3, then always the pair
 * that has played least (higher-ranked pairs first), so everyone's games stay level as the list goes on.
 * Singles are A1 vs B1, A2 vs B2… and are mixed in between the doubles so nobody plays twice in a row
 * where that can be avoided.
 */

export interface GeneratedMatch {
  kind: MatchKind;
  a: PlayerId[];
  b: PlayerId[];
  /** 1-based court number (present when generated for 2+ courts). */
  court?: number;
}

type Pair = [number, number];

const pairKey = ([i, j]: Pair) => `${i}-${j}`;

/**
 * Doubles pairs for one team, by rank (0 = top): (0,1) opens (and (0,2) second on a single court),
 * then the unused pair whose two players have played least, then the higher-ranked pair. When every
 * pair has played, a new round starts. On multiple courts, skipping the forced (0,2) second pair lets
 * disjoint opening pairs like (0,1) and (2,3) run simultaneously.
 */
export function pairOrder(n: number, count: number, forceSecond = true): Pair[] {
  if (n < 2 || count <= 0) return [];
  const all: Pair[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) all.push([i, j]);
  const games = new Array<number>(n).fill(0);
  const out: Pair[] = [];
  let used = new Set<string>();
  while (out.length < count) {
    if (used.size === all.length) used = new Set();
    const opening: Pair | null = out.length === 0 ? [0, 1] : forceSecond && out.length === 1 && n >= 3 ? [0, 2] : null;
    const avail = all.filter((p) => !used.has(pairKey(p)));
    // On multi-court schedules, prefer pairing minimum-game players who have the fewest unused partners
    // left among other minimum-game players (MRV), avoiding odd traps like leaving an already-used [4,5] pair.
    let lowDeg: number[] | null = null;
    if (!forceSecond && !(opening && !used.has(pairKey(opening)))) {
      const minG = Math.min(...games);
      lowDeg = new Array<number>(n).fill(0);
      for (const [a, b] of avail) {
        if (games[a] === minG && games[b] === minG) {
          lowDeg[a] += 1;
          lowDeg[b] += 1;
        }
      }
    }
    const pick =
      opening && !used.has(pairKey(opening))
        ? opening
        : avail.sort((x, y) => {
            const gDiff = games[x[0]] + games[x[1]] - (games[y[0]] + games[y[1]]);
            if (gDiff !== 0) return gDiff;
            if (lowDeg) {
              const dDiff = lowDeg[x[0]] + lowDeg[x[1]] - (lowDeg[y[0]] + lowDeg[y[1]]);
              if (dDiff !== 0) return dDiff;
            }
            return x[0] + x[1] - (y[0] + y[1]) || x[0] - y[0];
          })[0];
    out.push(pick);
    used.add(pairKey(pick));
    games[pick[0]] += 1;
    games[pick[1]] += 1;
  }
  return out;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const lcm = (a: number, b: number): number => (a && b ? (a / gcd(a, b)) * b : 0);

/** Singles by rank: A1 v B1, A2 v B2…, shifting by one after each full cycle of distinct pairings. */
function singlesOrder(nA: number, nB: number, count: number): Pair[] {
  if (!nA || !nB) return [];
  const cycle = lcm(nA, nB);
  return Array.from({ length: count }, (_, k) => {
    const round = Math.floor(k / cycle);
    return [k % nA, (k + round) % nB] as Pair;
  });
}

/** Players in both games, so the next one can avoid them. */
const playersOf = (m: GeneratedMatch | undefined) => new Set(m ? [...m.a, ...m.b] : []);
const clashes = (m: GeneratedMatch, busy: Set<PlayerId>) => [...m.a, ...m.b].some((p) => busy.has(p));

/**
 * A player on both teams can't be on both sides of one match: swap in the least-used player from the
 * other side's list (or Team A's list if Team B has no spare). Returns null if no valid lineup exists.
 */
function untangle(m: GeneratedMatch, teamA: PlayerId[], teamB: PlayerId[], used: Map<PlayerId, number>): GeneratedMatch | null {
  if (!m.a.some((p) => m.b.includes(p))) return m;
  const a = [...m.a];
  const b = [...m.b];
  for (let i = 0; i < b.length; i++) {
    if (!a.includes(b[i])) continue;
    const spareB = teamB
      .filter((p) => !a.includes(p) && !b.includes(p))
      .sort((x, y) => (used.get(x) ?? 0) - (used.get(y) ?? 0) || teamB.indexOf(x) - teamB.indexOf(y))[0];
    if (spareB) {
      b[i] = spareB;
      continue;
    }
    const ai = a.indexOf(b[i]);
    const spareA = teamA
      .filter((p) => !a.includes(p) && !b.includes(p))
      .sort((x, y) => (used.get(x) ?? 0) - (used.get(y) ?? 0) || teamA.indexOf(x) - teamA.indexOf(y))[0];
    if (spareA) {
      a[ai] = spareA;
      continue;
    }
    return null;
  }
  return { ...m, a, b };
}

/**
 * The matches for two ranked teams: `doubles` doubles and `singles` singles, doubles first in each
 * pair of slots (M1 is always the top pairs' doubles when there are any). When `courts > 1`, packs
 * matches into conflict-free parallel waves across courts.
 */
export function generateMatches(teamA: PlayerId[], teamB: PlayerId[], doubles: number, singles: number, courts = 1): GeneratedMatch[] {
  const multi = courts > 1;
  const used = new Map<PlayerId, number>();
  const count = (m: GeneratedMatch) => {
    for (const p of [...m.a, ...m.b]) used.set(p, (used.get(p) ?? 0) + 1);
    return m;
  };
  const pairsA = pairOrder(teamA.length, doubles, !multi);
  const pairsB = pairOrder(teamB.length, doubles, !multi);
  const d: GeneratedMatch[] = [];
  for (let k = 0; k < Math.min(pairsA.length, pairsB.length); k++) {
    const fixed = untangle({ kind: 'doubles', a: pairsA[k].map((i) => teamA[i]), b: pairsB[k].map((i) => teamB[i]) }, teamA, teamB, used);
    if (fixed) d.push(count(fixed));
  }
  const s: GeneratedMatch[] = [];
  for (const [i, j] of singlesOrder(teamA.length, teamB.length, singles)) {
    const fixed = untangle({ kind: 'singles', a: [teamA[i]], b: [teamB[j]] }, teamA, teamB, used);
    if (fixed) s.push(count(fixed));
  }
  if (!multi) return mixIn(d, s);
  return packWaves(d, s, courts);
}

/** Players who'd play two matches in a row if `x` came right before `y`. */
function shared(x: GeneratedMatch | undefined, y: GeneratedMatch | undefined): number {
  if (!x || !y) return 0;
  const busy = playersOf(x);
  return [...y.a, ...y.b].filter((p) => busy.has(p)).length;
}

/** With this many singles or fewer, try every way of placing them; beyond it, place them one by one. */
const SEARCH_LIMIT = 9;

/**
 * Doubles in their order, alternating with singles (doubles first; whatever is left over goes at the
 * end). The singles go into their slots so that as few players as possible play twice in a row, and
 * otherwise in rank order.
 */
export function mixIn(doubles: GeneratedMatch[], singles: GeneratedMatch[]): GeneratedMatch[] {
  // The shape: D S D S … with the leftovers of either kind at the end.
  const slots: ('d' | 's')[] = [];
  for (let i = 0; i < Math.max(doubles.length, singles.length); i++) {
    if (i < doubles.length) slots.push('d');
    if (i < singles.length) slots.push('s');
  }
  const out: (GeneratedMatch | undefined)[] = [];
  let d = 0;
  for (const slot of slots) out.push(slot === 'd' ? doubles[d++] : undefined);
  const free = slots.flatMap((slot, i) => (slot === 's' ? [i] : []));

  if (singles.length <= SEARCH_LIMIT) {
    // Depth-first over the singles slots, keeping the arrangement with the fewest back-to-back players.
    let best: { cost: number; pick: number[] } | null = null;
    const used = new Array<boolean>(singles.length).fill(false);
    const pick: number[] = [];
    const walk = (k: number, cost: number) => {
      if (best && cost >= best.cost) return;
      if (k === free.length) {
        best = { cost, pick: [...pick] };
        return;
      }
      const at = free[k];
      for (let j = 0; j < singles.length; j++) {
        if (used[j]) continue;
        // Before it is a doubles or an already placed singles; after it, only a doubles is known yet.
        const after = slots[at + 1] === 'd' ? out[at + 1] : undefined;
        const c = shared(out[at - 1], singles[j]) + shared(singles[j], after);
        used[j] = true;
        pick.push(j);
        out[at] = singles[j];
        walk(k + 1, cost + c);
        out[at] = undefined;
        pick.pop();
        used[j] = false;
      }
    };
    walk(0, 0);
    const chosen = (best as { cost: number; pick: number[] } | null)?.pick ?? [];
    free.forEach((at, k) => (out[at] = singles[chosen[k]]));
  } else {
    const rest = [...singles];
    for (const at of free) {
      const before = playersOf(out[at - 1]);
      const around = new Set([...before, ...playersOf(slots[at + 1] === 'd' ? out[at + 1] : undefined)]);
      let i = rest.findIndex((m) => !clashes(m, around));
      if (i < 0) i = rest.findIndex((m) => !clashes(m, before));
      out[at] = rest.splice(Math.max(0, i), 1)[0];
    }
  }
  return out as GeneratedMatch[];
}

interface PoolItem {
  match: GeneratedMatch;
  players: PlayerId[];
  /** Rank order within its match kind (0 = top pair / top singles). */
  rank: number;
  /** Whether this is the opening top-doubles match (anchored to Wave 1, Court 1). */
  anchor: boolean;
}

const WAVE_SEARCH_BUDGET = 4000;

/**
 * Pack doubles and singles into simultaneous waves across `courts` courts:
 * 1. Hard rule: no player appears twice in the same wave.
 * 2. Maximize court fill per wave (leaving a court empty only when no non-clashing match fits).
 * 3. Spread doubles & singles evenly across waves (so doubles aren't stranded without court-mates).
 * 4. Minimize back-to-back repeats from the previous wave, then prefer higher-ranked matches first.
 */
export function packWaves(doubles: GeneratedMatch[], singles: GeneratedMatch[], courts: number): GeneratedMatch[] {
  const cap = Math.max(1, Math.round(courts));
  const pool: PoolItem[] = [
    ...doubles.map((match, i) => ({ match, players: [...match.a, ...match.b], rank: i, anchor: i === 0 })),
    ...singles.map((match, i) => ({ match, players: [...match.a, ...match.b], rank: i, anchor: false })),
  ];
  const out: GeneratedMatch[] = [];
  let prevPlayers = new Set<PlayerId>();

  while (pool.length > 0) {
    const anchorIdx = out.length === 0 ? pool.findIndex((p) => p.anchor) : -1;
    const remD = pool.filter((p) => p.match.kind === 'doubles').length;
    const estWaves = Math.ceil(pool.length / cap);
    // Keep doubles proportional across waves so singles remain available as court-mates for doubles.
    const targetDoubles = remD > 0 ? Math.min(cap, Math.max(1, Math.round(remD / estWaves))) : 0;

    // Total remaining appearances per player in the pool — players with highest remaining degree
    // must be scheduled early so they never strand the final waves with unavoidable clashes.
    const poolDeg = new Map<PlayerId, number>();
    for (const item of pool) {
      for (const p of item.players) poolDeg.set(p, (poolDeg.get(p) ?? 0) + 1);
    }

    // Order candidates heuristically so the bounded search reaches the best wave almost immediately.
    const repeatsOf = (item: PoolItem) => item.players.filter((p) => prevPlayers.has(p)).length;
    const urgencyOf = (item: PoolItem) => item.players.reduce((sum, p) => sum + (poolDeg.get(p) ?? 0), 0);
    const indices = pool.map((_, i) => i);
    indices.sort((ia, ib) => {
      const a = pool[ia];
      const b = pool[ib];
      if (a.anchor !== b.anchor) return a.anchor ? -1 : 1;
      const ua = urgencyOf(a);
      const ub = urgencyOf(b);
      if (ua !== ub) return ub - ua;
      const ra = repeatsOf(a);
      const rb = repeatsOf(b);
      if (ra !== rb) return ra - rb;
      if (a.match.kind !== b.match.kind) return a.match.kind === 'doubles' ? -1 : 1;
      return a.rank - b.rank;
    });

    interface WaveScore {
      pick: number[];
      size: number;
      /** Sum of remaining appearances exceeding the waves left after this wave (0 means packable without stranding). */
      overflow: number;
      mixDiff: number;
      repeats: number;
      rankSum: number;
    }

    const better = (a: WaveScore, b: WaveScore | null): boolean => {
      if (!b) return true;
      if (a.size !== b.size) return a.size > b.size;
      if (a.overflow !== b.overflow) return a.overflow < b.overflow;
      if (a.mixDiff !== b.mixDiff) return a.mixDiff < b.mixDiff;
      if (a.repeats !== b.repeats) return a.repeats < b.repeats;
      return a.rankSum < b.rankSum;
    };

    const scoreWave = (pick: number[]): WaveScore => {
      let dCount = 0;
      let repeats = 0;
      let rankSum = 0;
      const inWave = new Set<PlayerId>();
      for (const idx of pick) {
        const item = pool[idx];
        if (item.match.kind === 'doubles') dCount += 1;
        repeats += repeatsOf(item);
        rankSum += item.rank;
        for (const p of item.players) inWave.add(p);
      }
      const remWaves = Math.ceil((pool.length - pick.length) / cap);
      let overflow = 0;
      for (const [p, deg] of poolDeg) {
        const rem = deg - (inWave.has(p) ? 1 : 0);
        if (rem > remWaves) overflow += rem - remWaves;
      }
      return { pick: [...pick], size: pick.length, overflow, mixDiff: Math.abs(dCount - targetDoubles), repeats, rankSum };
    };

    const busy = new Set<PlayerId>();
    const chosen: number[] = [];
    const add = (idx: number) => {
      chosen.push(idx);
      for (const p of pool[idx].players) busy.add(p);
    };
    const remove = (idx: number) => {
      chosen.pop();
      for (const p of pool[idx].players) busy.delete(p);
    };
    const canAdd = (idx: number) => !pool[idx].players.some((p) => busy.has(p));

    // Seed with a fast greedy wave first so even huge pools always get full court utilization.
    if (anchorIdx >= 0) add(anchorIdx);
    for (const idx of indices) {
      if (chosen.length >= cap) break;
      if (idx === anchorIdx || !canAdd(idx)) continue;
      add(idx);
    }
    let best: WaveScore | null = scoreWave(chosen);
    while (chosen.length > (anchorIdx >= 0 ? 1 : 0)) remove(chosen[chosen.length - 1]);

    // Bounded branch-and-bound over remaining candidates to optimize fill, mix, and back-to-back repeats.
    let visited = 0;
    const candidates = anchorIdx >= 0 ? indices.filter((idx) => idx !== anchorIdx) : indices;
    const maxSize = Math.min(cap, pool.length);

    const walk = (pos: number) => {
      if (visited >= WAVE_SEARCH_BUDGET) return;
      visited += 1;

      if (chosen.length > 0) {
        const s = scoreWave(chosen);
        if (better(s, best)) best = s;
      }
      if (chosen.length >= maxSize || pos >= candidates.length) return;
      // Prune if even taking all remaining candidates can't reach the best size already found.
      if (best && chosen.length + (candidates.length - pos) < best.size) return;

      for (let i = pos; i < candidates.length; i++) {
        if (visited >= WAVE_SEARCH_BUDGET) return;
        const idx = candidates[i];
        if (!canAdd(idx)) continue;
        add(idx);
        walk(i + 1);
        remove(idx);
      }
    };

    walk(0);
    if (anchorIdx >= 0) remove(anchorIdx);

    const waveItems = best!.pick
      .map((idx) => pool[idx])
      .sort((a, b) => {
        if (a.anchor !== b.anchor) return a.anchor ? -1 : 1;
        if (a.match.kind !== b.match.kind) return a.match.kind === 'doubles' ? -1 : 1;
        return a.rank - b.rank;
      });

    prevPlayers = new Set<PlayerId>();
    waveItems.forEach((item, i) => {
      out.push({ ...item.match, court: i + 1 });
      for (const p of item.players) prevPlayers.add(p);
    });

    const removeSet = new Set(best!.pick);
    for (let i = pool.length - 1; i >= 0; i--) {
      if (removeSet.has(i)) pool.splice(i, 1);
    }
  }

  return out;
}
