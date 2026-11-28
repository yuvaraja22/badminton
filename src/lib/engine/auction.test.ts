import { describe, expect, it } from 'vitest';
import type { Auction } from '../types';
import {
  applyAdminSell,
  applyAdminUnsold,
  applyOpenBid,
  applyOpenPass,
  applyRedoCurrentLot,
  applySealedSettle,
  applySealedSubmission,
  applyStartReauctionRound,
  applyStartSealedTieBreaker,
  applyUndoLastBid,
  applyUndoLastSale,
  bothTeamsFull,
  buildFinalTeams,
  buildInitialAuction,
  maxBidFor,
  minNextBid,
  openLot,
  quickBidAmounts,
  reserveRequiredFor,
  resolveSealedBids,
  validateOpenBid,
  validateSealedBid,
} from './auction';

const NAMES: Record<string, string> = {
  cA: 'Vikram',
  cB: 'Anu',
  p1: 'Rohan',
  p2: 'Meera',
  p3: 'Karthik',
  p4: 'Diya',
  p5: 'Arjun',
  p6: 'Neha',
  c1: 'Sam',
};
const RATINGS: Record<string, number> = { p1: 4.8, p2: 4.2, p3: 3.5, p4: 3.0, p5: 2.5, p6: 2.0 };

const makeAuction = (overrides: Partial<Parameters<typeof buildInitialAuction>[0]> = {}): Auction => ({
  id: 't1',
  ...buildInitialAuction({
    tournamentId: 't1',
    runId: 'r1',
    mode: 'open',
    order: 'rating',
    defaultBasePrice: 50,
    minIncrement: 10,
    teams: {
      a: { name: 'Smashers', color: 'blue', captainId: 'cA', startPurse: 500 },
      b: { name: 'Drop Shots', color: 'orange', captainId: 'cB', startPurse: 500 },
    },
    pool: ['p1', 'p2', 'p3', 'p4'],
    strengthOf: (id) => RATINGS[id] ?? 3,
    nameOf: (id) => NAMES[id] ?? id,
    now: 1000,
    ...overrides,
  }),
});

describe('buildInitialAuction', () => {
  it('excludes playing captains and common players from the bidding pool and orders by rating', () => {
    const a = makeAuction({ pool: ['cA', 'cB', 'c1', 'p4', 'p1', 'p3', 'p2'], commonPlayers: ['c1'] });
    expect(a.queue).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(a.targetPicks).toBe(2);
    expect(a.commonPlayers).toEqual(['c1']);
    expect(a.minBasePrice).toBe(50);
    expect(a.runId).toBe('r1');
    expect(a.revealedKeys).toEqual([]);
  });

  it('supports odd pools with floor(pool / 2) target picks and per-player base price overrides', () => {
    const a = makeAuction({
      pool: ['p1', 'p2', 'p3', 'p4', 'p5'],
      basePriceOverrides: { p1: 100, p5: 20 },
    });
    expect(a.targetPicks).toBe(2);
    expect(a.basePrices.p1).toBe(100);
    expect(a.basePrices.p5).toBe(20);
    expect(a.minBasePrice).toBe(20);
  });

  it('rejects duplicate captains, tiny pools, non-integer overrides, and unsolvable single or combined purses', () => {
    expect(() =>
      makeAuction({
        teams: {
          a: { name: null, color: 'blue', captainId: 'cA', startPurse: 500 },
          b: { name: null, color: 'orange', captainId: 'cA', startPurse: 500 },
        },
      }),
    ).toThrow(/different captains/i);
    expect(() => makeAuction({ pool: ['p1'] })).toThrow(/at least 2/i);
    expect(() => makeAuction({ basePriceOverrides: { p1: 12.5 } })).toThrow(/whole numbers/i);
    expect(() =>
      makeAuction({
        teams: {
          a: { name: null, color: 'blue', captainId: 'cA', startPurse: 80 },
          b: { name: null, color: 'orange', captainId: 'cB', startPurse: 500 },
        },
      }),
    ).toThrow(/too low/i);
    // Asymmetric base prices [10, 10, 100, 100]: each team alone needs 20, but combined needs 220.
    expect(() =>
      makeAuction({
        basePriceOverrides: { p1: 10, p2: 10, p3: 100, p4: 100 },
        teams: {
          a: { name: null, color: 'blue', captainId: 'cA', startPurse: 50 },
          b: { name: null, color: 'orange', captainId: 'cB', startPurse: 50 },
        },
      }),
    ).toThrow(/Combined starting purses/i);
  });
});

describe('maxBidFor, reserveRequiredFor & dynamic minBasePrice', () => {
  it('reserves the cheapest remaining base prices for unfilled spots and ratchets minBasePrice', () => {
    let a = makeAuction({
      pool: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
      defaultBasePrice: 50,
      basePriceOverrides: { p1: 120, p2: 100, p5: 30, p6: 40 },
    });
    // 6 players -> targetPicks = 3. Open p5 (30) first: remaining pool has min price 40.
    a = openLot(a, 'p5', 1001);
    expect(a.minBasePrice).toBe(40);
    // Remaining pool after p5 has prices [40, 50, 50, 100, 120]. Needs 2 more spots -> cheapest 2 = 40 + 50 = 90.
    expect(reserveRequiredFor(a, 'a', 'p5')).toBe(90);
    expect(maxBidFor(a, 'a')).toBe(500 - 90);
  });

  it('drops reserve to 0 on the final pick and returns maxBid 0 once squad is full', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    expect(maxBidFor(a, 'a')).toBe(450); // 1 spot left after p1 -> reserve 50
    a = applyOpenBid(a, 'a', 200, 1002);
    a = applyOpenPass(a, 'b', 1003); // sold to A for 200 (purse 300, 1 spot left)
    a = openLot(a, 'p2', 1004);
    expect(maxBidFor(a, 'a')).toBe(300); // final spot -> reserve 0
    a = applyOpenBid(a, 'a', 300, 1005);
    a = applyOpenPass(a, 'b', 1006); // A is now full (2/2)
    expect(maxBidFor(a, 'a')).toBe(0);
  });
});

describe('Open ascending mode', () => {
  it('handles opening bid, raises, custom jumps, quick amounts, and pass-to-sell', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    expect(minNextBid(a)).toBe(50);
    expect(quickBidAmounts(a, 'a')).toEqual([50, 60, 70, 100]);

    expect(validateOpenBid(a, 'a', 40)).toMatch(/at least 50/i);
    expect(validateOpenBid(a, 'a', 460)).toMatch(/Maximum legal bid is 450/i);

    a = applyOpenBid(a, 'a', 50, 1002);
    expect(validateOpenBid(a, 'a', 60)).toMatch(/already hold/i);
    expect(validateOpenBid(a, 'b', 55)).toMatch(/at least 60/i);

    a = applyOpenBid(a, 'b', 120, 1003);
    expect(a.currentLot?.currentBid).toBe(120);
    expect(a.currentLot?.highestBidder).toBe('b');

    a = applyOpenPass(a, 'a', 1004);
    expect(a.currentLot?.phase).toBe('sold');
    expect(a.currentLot?.winner).toBe('b');
    expect(a.currentLot?.finalAmount).toBe(120);
    expect(a.currentLot?.settledBy).toBe('bid');
    expect(a.teams.b.purse).toBe(380);
    expect(a.teams.b.picks).toEqual(['p1']);
    expect(a.sales).toHaveLength(1);
  });

  it('supports basePrice 0 full flow in open mode', () => {
    let a = openLot(makeAuction({ defaultBasePrice: 0 }), 'p1', 1001);
    expect(minNextBid(a)).toBe(0);
    a = applyOpenBid(a, 'a', 0, 1002);
    a = applyOpenPass(a, 'b', 1003);
    expect(a.currentLot?.phase).toBe('sold');
    expect(a.currentLot?.finalAmount).toBe(0);
    expect(a.teams.a.purse).toBe(500);
    expect(a.teams.a.picks).toEqual(['p1']);
  });

  it('sells instantly if the other captain passed before any bid was placed', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    a = applyOpenPass(a, 'a', 1002);
    expect(a.currentLot?.phase).toBe('bidding');
    expect(a.currentLot?.passed).toEqual({ a: true, b: false });

    a = applyOpenBid(a, 'b', 50, 1003);
    expect(a.currentLot?.phase).toBe('sold');
    expect(a.currentLot?.winner).toBe('b');
    expect(a.teams.b.picks).toEqual(['p1']);
  });

  it('marks unsold when both captains pass without bidding, and supports re-auction round', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    a = applyOpenPass(a, 'a', 1002);
    a = applyOpenPass(a, 'b', 1003);
    expect(a.currentLot?.phase).toBe('unsold');
    expect(a.unsold).toEqual(['p1']);

    for (const id of ['p2', 'p3', 'p4']) {
      a = openLot(a, id, 1010);
      a = applyAdminUnsold(a, 1011);
    }
    expect(a.queue).toEqual([]);
    expect(a.unsold).toEqual(['p1', 'p2', 'p3', 'p4']);

    a = applyStartReauctionRound(a, (id) => RATINGS[id] ?? 3, (id) => NAMES[id] ?? id, 1020);
    expect(a.round).toBe(2);
    expect(a.queue).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(a.unsold).toEqual([]);
  });

  it('supports admin gavel sell, redo lot in open mode, undo last bid, and undo last sale', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    a = applyOpenBid(a, 'a', 50, 1002);
    a = applyRedoCurrentLot(a, 1003);
    expect(a.currentLot?.id).toBe('r1_lot_2');
    expect(a.currentLot?.bids).toEqual([]);

    a = applyOpenBid(a, 'a', 50, 1004);
    a = applyOpenBid(a, 'b', 90, 1005);
    a = applyUndoLastBid(a, 1006);
    expect(a.currentLot?.currentBid).toBe(50);
    expect(a.currentLot?.highestBidder).toBe('a');

    a = applyAdminSell(a, 1007);
    expect(a.teams.a.purse).toBe(450);
    expect(a.teams.a.picks).toEqual(['p1']);

    // Open p2, then undo p1 sale -> both p1 and interrupted p2 return to front of queue
    a = openLot(a, 'p2', 1008);
    a = applyUndoLastSale(a, 1009);
    expect(a.teams.a.purse).toBe(500);
    expect(a.teams.a.picks).toEqual([]);
    expect(a.sales).toEqual([]);
    expect(a.currentLot).toBeNull();
    expect(a.queue.slice(0, 2)).toEqual(['p1', 'p2']);
  });

  it('pre-passes a full team when opening remaining lots so the other team can claim uncontested', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    a = applyOpenBid(a, 'a', 50, 1002);
    a = applyOpenPass(a, 'b', 1003);
    a = openLot(a, 'p2', 1004);
    a = applyOpenBid(a, 'a', 50, 1005);
    a = applyOpenPass(a, 'b', 1006);
    a = openLot(a, 'p3', 1007);
    expect(a.currentLot?.passed).toEqual({ a: true, b: false });
    a = applyOpenBid(a, 'b', 50, 1008);
    expect(a.currentLot?.phase).toBe('sold');
    expect(a.currentLot?.winner).toBe('b');
    a = openLot(a, 'p4', 1009);
    a = applyOpenBid(a, 'b', 50, 1010);
    expect(bothTeamsFull(a)).toBe(true);
  });
});

describe('Sealed bid mode', () => {
  it('auto-reveals once both captains submit, records revealedKeys, resolves winner, and settles sale', () => {
    let a = openLot(makeAuction({ mode: 'sealed' }), 'p1', 2000);
    expect(validateSealedBid(a, 'a', 150)).toBeNull();
    expect(validateSealedBid(a, 'a', null)).toBeNull();
    expect(validateSealedBid(a, 'a', 40)).toMatch(/at least 50/i);

    a = applySealedSubmission(a, 'a', 2001);
    expect(a.currentLot?.phase).toBe('bidding');
    expect(a.revealedKeys).toEqual([]);

    a = applySealedSubmission(a, 'b', 2002);
    expect(a.currentLot?.phase).toBe('revealed');
    expect(a.revealedKeys).toEqual(['r1_lot_1_s1']);

    const res = resolveSealedBids(150, 120, a.currentLot!.tiedAt);
    expect(res).toEqual({ outcome: 'sold', winner: 'a', amount: 150 });

    a = applySealedSettle(a, { kind: 'sold', team: 'a', amount: 150 }, 2003);
    expect(a.currentLot?.phase).toBe('sold');
    expect(a.currentLot?.settledBy).toBe('bid');
    expect(a.teams.a.purse).toBe(350);
    expect(a.teams.a.picks).toEqual(['p1']);
  });

  it('handles full-team auto-submit, unsold settle, insufficient purse, and coin flip metadata', () => {
    let a = makeAuction({ mode: 'sealed', defaultBasePrice: 0 });
    a = openLot(a, 'p1', 2000);
    a = applySealedSubmission(a, 'a', 2001);
    a = applySealedSubmission(a, 'b', 2002);
    a = applySealedSettle(a, { kind: 'sold', team: 'a', amount: 0, settledBy: 'coin' }, 2003);
    expect(a.currentLot?.settledBy).toBe('coin');

    a = openLot(a, 'p2', 2004);
    a = applySealedSubmission(a, 'a', 2005);
    a = applySealedSubmission(a, 'b', 2006);
    a = applySealedSettle(a, { kind: 'sold', team: 'a', amount: 100 }, 2007);
    // Team A is now full (2/2). Opening p3 pre-submits A -> B's single submit immediately reveals!
    a = openLot(a, 'p3', 2008);
    expect(a.currentLot?.sealedSubmitted).toEqual({ a: true, b: false });
    a = applySealedSubmission(a, 'b', 2009);
    expect(a.currentLot?.phase).toBe('revealed');
    expect(() => applySealedSettle(a, { kind: 'sold', team: 'a', amount: 50 }, 2010)).toThrow(/already full/i);
    expect(() => applySealedSettle(a, { kind: 'sold', team: 'b', amount: 999 }, 2010)).toThrow(/enough purse/i);

    a = applySealedSettle(a, { kind: 'unsold' }, 2011);
    expect(a.currentLot?.phase).toBe('unsold');
    expect(a.unsold).toEqual(['p3']);
  });

  it('handles ties, instant tie-breaker re-bids, deadlock detection, and undo interrupting revealed lot', () => {
    let a = openLot(makeAuction({ mode: 'sealed' }), 'p1', 2000);
    a = applySealedSubmission(a, 'a', 2001);
    a = applySealedSubmission(a, 'b', 2002);
    expect(resolveSealedBids(150, 150, null)).toEqual({ outcome: 'tie', amount: 150 });

    a = applyStartSealedTieBreaker(a, 150, 2003);
    expect(a.currentLot?.phase).toBe('bidding');
    expect(a.currentLot?.subRound).toBe(2);
    expect(a.currentLot?.sealedKey).toBe('r1_lot_1_s2');
    expect(a.currentLot?.minBid).toBe(160);
    expect(a.currentLot?.tiedAt).toBe(150);
    expect(validateSealedBid(a, 'a', 150)).toMatch(/at least 160/i);

    a = applySealedSubmission(a, 'a', 2004);
    a = applySealedSubmission(a, 'b', 2005);
    expect(a.revealedKeys).toEqual(['r1_lot_1_s1', 'r1_lot_1_s2']);
    expect(resolveSealedBids(null, null, a.currentLot!.tiedAt)).toEqual({ outcome: 'tie_deadlock', amount: 150 });
    expect(resolveSealedBids(null, null, null)).toEqual({ outcome: 'unsold' });

    // Settle p1, open p2 to revealed, then undo p1 -> p1 and p2 both return cleanly to queue
    a = applySealedSettle(a, { kind: 'sold', team: 'b', amount: 150, settledBy: 'coin' }, 2006);
    a = openLot(a, 'p2', 2007);
    a = applySealedSubmission(a, 'a', 2008);
    a = applySealedSubmission(a, 'b', 2009);
    a = applyUndoLastSale(a, 2010);
    expect(a.currentLot).toBeNull();
    expect(a.queue.slice(0, 2)).toEqual(['p1', 'p2']);
    expect(a.teams.b.purse).toBe(500);
  });
});

describe('Paused and finalized status guards', () => {
  it('blocks bidding and admin progression while paused, and blocks all mutations once finalized', () => {
    let a = openLot(makeAuction(), 'p1', 1001);
    a = applyOpenBid(a, 'a', 50, 1002);
    const paused: Auction = { ...a, status: 'paused' };
    expect(validateOpenBid(paused, 'b', 60)).toMatch(/paused/i);
    expect(() => applyOpenPass(paused, 'b', 1003)).toThrow(/paused/i);
    expect(() => applyAdminSell(paused, 1003)).toThrow(/paused/i);
    expect(() => applyAdminUnsold(paused, 1003)).toThrow(/paused/i);
    expect(() => applyRedoCurrentLot(paused, 1003)).toThrow(/paused/i);
    // Undo bid stays allowed while paused so admins can fix mistakes before resuming.
    expect(applyUndoLastBid(paused, 1003).currentLot?.bids).toEqual([]);

    const finalized: Auction = { ...a, status: 'finalized', sales: [{ playerId: 'p1', team: 'a', amount: 50, round: 1, at: 1002 }] };
    expect(validateOpenBid(finalized, 'b', 60)).toMatch(/ended/i);
    expect(() => openLot(finalized, 'p2', 1004)).toThrow(/ended/i);
    expect(() => applyUndoLastBid(finalized, 1004)).toThrow(/finalized/i);
    expect(() => applyUndoLastSale(finalized, 1004)).toThrow(/finalized/i);
  });
});

describe('buildFinalTeams', () => {
  it('combines playing captains, drafted picks, pre-marked common players, and all leftover choices', () => {
    let a = makeAuction({ pool: ['p1', 'p2', 'p3', 'p4', 'p5'], commonPlayers: ['c1'] });
    // targetPicks = 2; sell p1 -> A, p2 -> B, leave p3, p4, p5 in queue/unsold
    a = openLot(a, 'p1', 3001);
    a = applyOpenBid(a, 'a', 50, 3002);
    a = applyOpenPass(a, 'b', 3003);
    a = openLot(a, 'p2', 3004);
    a = applyOpenBid(a, 'b', 50, 3005);
    a = applyOpenPass(a, 'a', 3006);

    const teams = buildFinalTeams(a, { p3: 'a', p4: 'both', p5: 'out' });
    expect(teams.a.players).toEqual(['cA', 'p1', 'c1', 'p3', 'p4']);
    expect(teams.b.players).toEqual(['cB', 'p2', 'c1', 'p4']);
  });
});
