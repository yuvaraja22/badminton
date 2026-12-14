import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-badminton',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/admin@example.com'), { addedAt: 1 });
    await setDoc(doc(db, 'players/p1'), { name: 'Vikram', level: 5, active: true });
    await setDoc(doc(db, 'sessions/s1'), { title: 'Sunday Badminton Tournament', status: 'live', matches: {} });
    await setDoc(doc(db, 'meta/history'), { sessions: {} });
    await setDoc(doc(db, 'players/p2'), { name: 'Anu', level: 4, active: true });
    await setDoc(doc(db, 'links/vikram@example.com'), { playerId: 'p1' });
    await setDoc(doc(db, 'events/e1'), { date: '2026-10-26', status: 'planned', rsvps: {} });
    await setDoc(doc(db, 'events/e2'), { date: '2026-10-19', status: 'started', rsvps: {} });
    await setDoc(doc(db, 'trash/s0'), { kind: 'session', title: 'Old', date: '2026-10-01', data: {}, deletedAt: 1, deletedBy: 'Yuva' });
    await setDoc(doc(db, 'tournaments/t1'), { name: 'Cup', status: 'live', matches: { m1: { status: 'live', scoreA: 3, scoreB: 2, log: 'AABBA' } } });
  });
});

afterAll(async () => {
  await env?.cleanup();
});

const anon = () => env.unauthenticatedContext().firestore();
const viewer = () => env.authenticatedContext('viewer', { email: 'viewer@example.com', email_verified: true }).firestore();
const admin = () => env.authenticatedContext('admin', { email: 'admin@example.com', email_verified: true }).firestore();
// Vikram's Google account, linked to players/p1 by an admin.
const vikram = () => env.authenticatedContext('vikram', { email: 'vikram@example.com', email_verified: true }).firestore();
// Someone who signed up with the admin's address but never verified it.
const impostor = () => env.authenticatedContext('impostor', { email: 'admin@example.com', email_verified: false }).firestore();

describe('firestore.rules', () => {
  it('lets anyone read players, sessions and stats', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'players/p1')));
    await assertSucceeds(getDocs(collection(anon(), 'players')));
    await assertSucceeds(getDoc(doc(anon(), 'sessions/s1')));
    await assertSucceeds(getDoc(doc(anon(), 'meta/history')));
  });

  it('blocks writes from signed-out users and non-admins', async () => {
    for (const db of [anon(), viewer()]) {
      await assertFails(setDoc(doc(db, 'players/x'), { name: 'X', level: 3 }));
      await assertFails(updateDoc(doc(db, 'players/p1'), { level: 1 }));
      await assertFails(updateDoc(doc(db, 'sessions/s1'), { status: 'completed' }));
      await assertFails(setDoc(doc(db, 'meta/history'), { sessions: {} }));
      await assertFails(deleteDoc(doc(db, 'sessions/s1')));
    }
  });

  it('lets admins write', async () => {
    await assertSucceeds(setDoc(doc(admin(), 'players/p2'), { name: 'Anu', level: 3, active: true }));
    await assertSucceeds(updateDoc(doc(admin(), 'sessions/s1'), { 'matches.m1': { number: 1 } }));
    await assertSucceeds(setDoc(doc(admin(), 'meta/config'), { groupName: 'Badminton Tournament' }));
  });

  it('does not trust an unverified email', async () => {
    await assertFails(setDoc(doc(impostor(), 'players/p3'), { name: 'Hacker', level: 5 }));
  });

  it('keeps the admin list private', async () => {
    await assertFails(getDocs(collection(anon(), 'admins')));
    await assertFails(getDocs(collection(viewer(), 'admins')));
    await assertFails(getDoc(doc(viewer(), 'admins/admin@example.com')));
    // Everyone may check their own entry (that's how the app knows who is an admin).
    await assertSucceeds(getDoc(doc(viewer(), 'admins/viewer@example.com')));
    await assertSucceeds(getDocs(collection(admin(), 'admins')));
  });

  it('lets a linked player edit their own profile fields', async () => {
    await assertSucceeds(updateDoc(doc(vikram(), 'players/p1'), { bio: 'Smash first', hand: 'right', position: 'back', racket: 'Astrox 88D' }));
    await assertSucceeds(updateDoc(doc(vikram(), 'players/p1'), { name: 'Vikram K', photo: 'data:image/jpeg;base64,abc' }));
    await assertSucceeds(updateDoc(doc(vikram(), 'players/p1'), { bio: null, racket: null }));
  });

  it('keeps levels, other players and oversized values out of reach', async () => {
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { level: 5.5 }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { active: false }));
    await assertFails(updateDoc(doc(vikram(), 'players/p2'), { bio: 'not me' }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { bio: 'x'.repeat(161) }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { hand: 'both' }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { name: '   ' }));
    await assertFails(updateDoc(doc(viewer(), 'players/p1'), { bio: 'hi' }));
    await assertFails(setDoc(doc(vikram(), 'sessions/s2'), { title: 'Mine' }));
  });

  it('lets a linked player RSVP only for themselves', async () => {
    await assertSucceeds(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at: Date.now() } }));
    await assertSucceeds(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'out', at: Date.now() } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p2': { status: 'in', at: Date.now() } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'maybe', at: Date.now() } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { date: '2026-10-27' }));
    await assertFails(updateDoc(doc(viewer(), 'events/e1'), { 'rsvps.p2': { status: 'in', at: Date.now() } }));
    await assertSucceeds(updateDoc(doc(admin(), 'events/e1'), { note: 'Court 2' }));
  });

  it('checks guests and when an RSVP was given', async () => {
    const at = Date.now();
    await assertSucceeds(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at, guests: 2 } }));
    // Changing only the guests keeps the original time (the place in the queue)…
    await assertSucceeds(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at, guests: 1 } }));
    // …but nobody can backdate an answer to jump the waitlist, bring more than 3, or add other fields.
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at: 1, guests: 1 } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at, guests: 4 } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at, guests: 1.5 } }));
    await assertFails(updateDoc(doc(vikram(), 'events/e1'), { 'rsvps.p1': { status: 'in', at, vip: true } }));
    // A plan that already started takes no more answers.
    await assertFails(updateDoc(doc(vikram(), 'events/e2'), { 'rsvps.p1': { status: 'in', at: Date.now() } }));
  });

  it('only accepts uploaded photos on a player’s own profile', async () => {
    await assertSucceeds(updateDoc(doc(vikram(), 'players/p1'), { photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { photo: 'https://example.com/pixel.gif' }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { photo: 'data:text/html;base64,PGgxPg==' }));
    await assertSucceeds(updateDoc(doc(vikram(), 'players/p1'), { photo: null }));
  });

  it('keeps recently deleted items to admins', async () => {
    await assertFails(getDoc(doc(anon(), 'trash/s0')));
    await assertFails(getDocs(collection(viewer(), 'trash')));
    await assertFails(setDoc(doc(viewer(), 'trash/x'), { kind: 'session' }));
    await assertSucceeds(getDocs(collection(admin(), 'trash')));
    await assertSucceeds(deleteDoc(doc(admin(), 'trash/s0')));
  });

  it('lets someone not yet linked ask to be linked, privately', async () => {
    const claim = { playerId: 'p2', name: 'Viewer', at: Date.now() };
    await assertSucceeds(setDoc(doc(viewer(), 'claims/viewer@example.com'), claim));
    await assertSucceeds(getDoc(doc(viewer(), 'claims/viewer@example.com')));
    // Not for someone else's email, not for a player that doesn't exist, no extra fields.
    await assertFails(setDoc(doc(viewer(), 'claims/other@example.com'), claim));
    await assertFails(setDoc(doc(viewer(), 'claims/viewer@example.com'), { ...claim, playerId: 'nobody' }));
    await assertFails(setDoc(doc(viewer(), 'claims/viewer@example.com'), { ...claim, approved: true }));
    // Already linked, or signed out, or unverified: no.
    await assertFails(setDoc(doc(vikram(), 'claims/vikram@example.com'), claim));
    await assertFails(setDoc(doc(anon(), 'claims/viewer@example.com'), claim));
    await assertFails(setDoc(doc(impostor(), 'claims/admin@example.com'), claim));
    // Only admins see everyone's requests; the person can withdraw theirs.
    await assertFails(getDocs(collection(viewer(), 'claims')));
    await assertFails(getDoc(doc(vikram(), 'claims/viewer@example.com')));
    await assertSucceeds(getDocs(collection(admin(), 'claims')));
    await assertSucceeds(deleteDoc(doc(viewer(), 'claims/viewer@example.com')));
  });

  it('keeps player links private and admin-managed', async () => {
    await assertSucceeds(getDoc(doc(vikram(), 'links/vikram@example.com')));
    await assertFails(getDoc(doc(viewer(), 'links/vikram@example.com')));
    await assertFails(getDocs(collection(vikram(), 'links')));
    await assertFails(setDoc(doc(vikram(), 'links/vikram@example.com'), { playerId: 'p2' }));
    await assertSucceeds(setDoc(doc(admin(), 'links/anu@example.com'), { playerId: 'p2' }));
    await assertFails(setDoc(doc(admin(), 'links/Anu@Example.com'), { playerId: 'p2' }));
    await assertSucceeds(getDocs(collection(admin(), 'links')));
  });

  it('only admins can add admins, using lowercase emails', async () => {
    await assertFails(setDoc(doc(viewer(), 'admins/viewer@example.com'), { addedAt: 2 }));
    await assertSucceeds(setDoc(doc(admin(), 'admins/friend@example.com'), { addedAt: 2 }));
    await assertFails(setDoc(doc(admin(), 'admins/Friend@Example.com'), { addedAt: 2 }));
  });

  it('lets anyone follow a tournament but only admins set it up and keep score', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'tournaments/t1')));
    await assertSucceeds(getDocs(collection(anon(), 'tournaments')));
    const point = { 'matches.m1.log': 'AABBAA', 'matches.m1.scoreA': 4 };
    await assertFails(updateDoc(doc(anon(), 'tournaments/t1'), point));
    await assertFails(updateDoc(doc(viewer(), 'tournaments/t1'), point));
    await assertFails(updateDoc(doc(vikram(), 'tournaments/t1'), point)); // a linked player can't keep score
    await assertFails(updateDoc(doc(impostor(), 'tournaments/t1'), point));
    await assertFails(setDoc(doc(viewer(), 'tournaments/t2'), { name: 'Mine' }));
    await assertSucceeds(updateDoc(doc(admin(), 'tournaments/t1'), point));
    await assertSucceeds(setDoc(doc(admin(), 'tournaments/t2'), { name: 'Next one', status: 'upcoming', matches: {} }));
    await assertSucceeds(deleteDoc(doc(admin(), 'tournaments/t2')));
  });

  it('enforces captain-only bidding, reserve bounds, paused guards, and pass-to-sell in open auctions', async () => {
    const anu = () => env.authenticatedContext('anu', { email: 'anu@example.com', email_verified: true }).firestore();
    const unverifiedCap = () => env.authenticatedContext('badvik', { email: 'vikram@example.com', email_verified: false }).firestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'links/anu@example.com'), { playerId: 'p2' });
    });

    const makeLot = (overrides: Record<string, unknown> = {}) => ({
      id: 'r1_lot_1',
      playerId: 'p3',
      basePrice: 50,
      phase: 'bidding',
      subRound: 1,
      sealedKey: 'r1_lot_1_s1',
      currentBid: null as number | null,
      highestBidder: null as 'a' | 'b' | null,
      bids: [] as { team: 'a' | 'b'; amount: number; at: number }[],
      passed: { a: false, b: false },
      minBid: 50,
      sealedSubmitted: { a: false, b: false },
      winner: null as 'a' | 'b' | null,
      finalAmount: null as number | null,
      settledBy: null as 'bid' | 'coin' | 'award' | null,
      tiedAt: null as number | null,
      ...overrides,
    });

    const baseLot = makeLot();
    const openAuction = {
      tournamentId: 't1',
      runId: 'r1',
      status: 'live',
      mode: 'open',
      order: 'rating',
      defaultBasePrice: 50,
      minBasePrice: 50,
      minIncrement: 10,
      targetPicks: 2,
      round: 1,
      lotSeq: 1,
      teams: {
        a: { name: 'Blue', color: 'blue', captainId: 'p1', startPurse: 300, purse: 300, picks: [] as string[] },
        b: { name: 'Orange', color: 'orange', captainId: 'p2', startPurse: 300, purse: 300, picks: [] as string[] },
      },
      basePrices: { p3: 50, p4: 50, p5: 50, p6: 50 },
      queue: ['p4', 'p5', 'p6'],
      unsold: [] as string[],
      sales: [] as { playerId: string; team: 'a' | 'b'; amount: number; round: number; at: number }[],
      commonPlayers: [] as string[],
      revealedKeys: [] as string[],
      currentLot: baseLot,
      createdAt: 1,
      updatedAt: 1,
    };

    // Only admins can create an auction; anyone can watch live.
    await assertFails(setDoc(doc(vikram(), 'auctions/open1'), openAuction));
    await assertSucceeds(setDoc(doc(admin(), 'auctions/open1'), openAuction));
    await assertSucceeds(getDoc(doc(anon(), 'auctions/open1')));

    // Non-captain & unverified captain cannot bid; captain cannot violate base price, reserve (max 250), or inject extra keys.
    const bidA50 = makeLot({ currentBid: 50, highestBidder: 'a', bids: [{ team: 'a', amount: 50, at: 2 }] });
    await assertFails(updateDoc(doc(viewer(), 'auctions/open1'), { currentLot: bidA50, updatedAt: 2 }));
    await assertFails(updateDoc(doc(unverifiedCap(), 'auctions/open1'), { currentLot: bidA50, updatedAt: 2 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: makeLot({ currentBid: 40, highestBidder: 'a', bids: [{ team: 'a', amount: 40, at: 2 }] }), updatedAt: 2 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: makeLot({ currentBid: 260, highestBidder: 'a', bids: [{ team: 'a', amount: 260, at: 2 }] }), updatedAt: 2 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: { ...bidA50, hacked: true }, updatedAt: 2 }));
    // Captain A cannot spoof a bid as Team B.
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: makeLot({ currentBid: 50, highestBidder: 'b', bids: [{ team: 'b', amount: 50, at: 2 }] }), updatedAt: 2 }));

    // Paused auction blocks captain bids and passes.
    await assertSucceeds(updateDoc(doc(admin(), 'auctions/open1'), { status: 'paused', updatedAt: 1 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: bidA50, updatedAt: 2 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: makeLot({ passed: { a: true, b: false } }), updatedAt: 2 }));
    await assertSucceeds(updateDoc(doc(admin(), 'auctions/open1'), { status: 'live', updatedAt: 2 }));

    // Captain A opens at 50; cannot outbid themselves or pass while leading; Captain B must raise by >= minIncrement (10).
    await assertSucceeds(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: bidA50, updatedAt: 2 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: { ...bidA50, passed: { a: true, b: false } }, updatedAt: 3 }));
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: { ...bidA50, currentBid: 60, highestBidder: 'a', bids: [...bidA50.bids, { team: 'a', amount: 60, at: 3 }] }, updatedAt: 3 }));
    await assertFails(updateDoc(doc(anu(), 'auctions/open1'), { currentLot: { ...bidA50, currentBid: 55, highestBidder: 'b', bids: [...bidA50.bids, { team: 'b', amount: 55, at: 3 }] }, updatedAt: 3 }));

    // Captain B raises to 100.
    const bidB100 = { ...bidA50, currentBid: 100, highestBidder: 'b' as const, bids: [...bidA50.bids, { team: 'b' as const, amount: 100, at: 3 }] };
    await assertSucceeds(updateDoc(doc(anu(), 'auctions/open1'), { currentLot: bidB100, updatedAt: 3 }));

    // Captain A passes -> instantly sells to Team B for 100.
    await assertSucceeds(
      updateDoc(doc(vikram(), 'auctions/open1'), {
        currentLot: { ...bidB100, passed: { a: true, b: false }, phase: 'sold', winner: 'b', finalAmount: 100, settledBy: 'bid' },
        teams: {
          a: openAuction.teams.a,
          b: { ...openAuction.teams.b, purse: 200, picks: ['p3'] },
        },
        sales: [{ playerId: 'p3', team: 'b', amount: 100, round: 1, at: 4 }],
        updatedAt: 4,
      }),
    );

    // Once sold, captains cannot keep mutating the auction.
    await assertFails(updateDoc(doc(anu(), 'auctions/open1'), { queue: [], updatedAt: 5 }));

    // Lot 2: Captain A pre-passes -> Captain B passes -> instant unsold.
    const lot2 = makeLot({ id: 'r1_lot_2', playerId: 'p4', sealedKey: 'r1_lot_2_s1' });
    await assertSucceeds(updateDoc(doc(admin(), 'auctions/open1'), { currentLot: lot2, queue: ['p5', 'p6'], lotSeq: 2, updatedAt: 6 }));
    const lot2PassA = { ...lot2, passed: { a: true, b: false } };
    await assertSucceeds(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: lot2PassA, updatedAt: 7 }));
    // Captain A cannot bid after passing.
    await assertFails(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: { ...lot2PassA, currentBid: 50, highestBidder: 'a', bids: [{ team: 'a', amount: 50, at: 8 }] }, updatedAt: 8 }));
    await assertSucceeds(
      updateDoc(doc(anu(), 'auctions/open1'), {
        currentLot: { ...lot2PassA, passed: { a: true, b: true }, phase: 'unsold' },
        unsold: ['p4'],
        updatedAt: 8,
      }),
    );

    // Lot 3: Captain A pre-passes -> Captain B bids basePrice -> instant win!
    const lot3 = makeLot({ id: 'r1_lot_3', playerId: 'p5', sealedKey: 'r1_lot_3_s1' });
    await assertSucceeds(updateDoc(doc(admin(), 'auctions/open1'), { currentLot: lot3, queue: ['p6'], lotSeq: 3, updatedAt: 9 }));
    const lot3PassA = { ...lot3, passed: { a: true, b: false } };
    await assertSucceeds(updateDoc(doc(vikram(), 'auctions/open1'), { currentLot: lot3PassA, updatedAt: 10 }));
    await assertSucceeds(
      updateDoc(doc(anu(), 'auctions/open1'), {
        currentLot: { ...lot3PassA, currentBid: 50, highestBidder: 'b', bids: [{ team: 'b', amount: 50, at: 11 }], phase: 'sold', winner: 'b', finalAmount: 50, settledBy: 'bid' },
        teams: {
          a: openAuction.teams.a,
          b: { ...openAuction.teams.b, purse: 150, picks: ['p3', 'p5'] },
        },
        sales: [
          { playerId: 'p3', team: 'b', amount: 100, round: 1, at: 4 },
          { playerId: 'p5', team: 'b', amount: 50, round: 1, at: 11 },
        ],
        updatedAt: 11,
      }),
    );
  });

  it('keeps sealed bids strictly secret (even from admins and after lot restarts) until both captains submit', async () => {
    const anu = () => env.authenticatedContext('anu', { email: 'anu@example.com', email_verified: true }).firestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'links/anu@example.com'), { playerId: 'p2' });
    });

    const sealedLot = {
      id: 'r1_lot_1',
      playerId: 'p3',
      basePrice: 50,
      phase: 'bidding',
      subRound: 1,
      sealedKey: 'r1_lot_1_s1',
      currentBid: null,
      highestBidder: null,
      bids: [],
      passed: { a: false, b: false },
      minBid: 50,
      sealedSubmitted: { a: false, b: false },
      winner: null,
      finalAmount: null,
      settledBy: null,
      tiedAt: null,
    };
    const sealedAuction = {
      tournamentId: 't1',
      runId: 'r1',
      status: 'live',
      mode: 'sealed',
      order: 'rating',
      defaultBasePrice: 50,
      minBasePrice: 50,
      minIncrement: 10,
      targetPicks: 2,
      round: 1,
      lotSeq: 1,
      teams: {
        a: { name: 'Blue', color: 'blue', captainId: 'p1', startPurse: 300, purse: 300, picks: [] as string[] },
        b: { name: 'Orange', color: 'orange', captainId: 'p2', startPurse: 300, purse: 300, picks: [] as string[] },
      },
      basePrices: { p3: 50, p4: 50, p5: 50, p6: 50 },
      queue: ['p4', 'p5', 'p6'],
      unsold: [] as string[],
      sales: [] as unknown[],
      commonPlayers: [] as string[],
      revealedKeys: [] as string[],
      currentLot: sealedLot,
      createdAt: 1,
      updatedAt: 1,
    };
    await assertSucceeds(setDoc(doc(admin(), 'auctions/sealed1'), sealedAuction));

    // Captain A cannot create an orphaned sealedBid without updating auctions/sealed1 in the same transaction/batch.
    const vDb = vikram();
    await assertFails(setDoc(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a'), { lotId: 'r1_lot_1', subRound: 1, team: 'a', amount: 140, at: 10 }));

    // Captain A atomically submits sealed bid 140 + sets sealedSubmitted.a = true.
    const batchA = writeBatch(vDb);
    batchA.set(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a'), { lotId: 'r1_lot_1', subRound: 1, team: 'a', amount: 140, at: 10 });
    batchA.update(doc(vDb, 'auctions/sealed1'), {
      currentLot: { ...sealedLot, sealedSubmitted: { a: true, b: false } },
      updatedAt: 10,
    });
    await assertSucceeds(batchA.commit());

    // Captain A can read own locked-in bid, cannot overwrite it.
    await assertSucceeds(getDoc(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(updateDoc(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a'), { amount: 200 }));

    // Captain B, spectators, AND even admins are blocked from reading or listing Team A's bid while bidding!
    const aDb = anu();
    await assertFails(getDoc(doc(aDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDoc(doc(anon(), 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDoc(doc(admin(), 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDocs(collection(admin(), 'auctions/sealed1/sealedBids')));

    // Even an admin CANNOT forge phase:'revealed' or append revealedKeys to peek before Captain B submits!
    await assertFails(updateDoc(doc(admin(), 'auctions/sealed1'), { revealedKeys: ['r1_lot_1_s1'], updatedAt: 10 }));
    await assertFails(updateDoc(doc(admin(), 'auctions/sealed1'), { 'currentLot.phase': 'revealed', updatedAt: 10 }));

    // If admin restarts the lot without revealing r1_lot_1_s1, r1_lot_1_s1_a MUST STILL stay unreadable!
    const restartedLot = { ...sealedLot, id: 'r1_lot_2', sealedKey: 'r1_lot_2_s1', sealedSubmitted: { a: false, b: false } };
    await assertSucceeds(updateDoc(doc(admin(), 'auctions/sealed1'), { lotSeq: 2, currentLot: restartedLot, updatedAt: 11 }));
    await assertFails(getDoc(doc(aDb, 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDoc(doc(anon(), 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDoc(doc(admin(), 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));
    await assertFails(getDocs(collection(admin(), 'auctions/sealed1/sealedBids')));

    // Now on restarted lot r1_lot_2_s1: Captain A submits Pass (null), Captain B submits 180 -> auto-reveals & records revealedKeys!
    const batchA2 = writeBatch(vDb);
    batchA2.set(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_2_s1_a'), { lotId: 'r1_lot_2', subRound: 1, team: 'a', amount: null, at: 12 });
    batchA2.update(doc(vDb, 'auctions/sealed1'), {
      currentLot: { ...restartedLot, sealedSubmitted: { a: true, b: false } },
      updatedAt: 12,
    });
    await assertSucceeds(batchA2.commit());

    const batchB2 = writeBatch(aDb);
    batchB2.set(doc(aDb, 'auctions/sealed1/sealedBids/r1_lot_2_s1_b'), { lotId: 'r1_lot_2', subRound: 1, team: 'b', amount: 180, at: 13 });
    batchB2.update(doc(aDb, 'auctions/sealed1'), {
      currentLot: { ...restartedLot, sealedSubmitted: { a: true, b: true }, phase: 'revealed' },
      revealedKeys: ['r1_lot_2_s1'],
      updatedAt: 13,
    });
    await assertSucceeds(batchB2.commit());

    // Now EVERYONE can read r1_lot_2_s1 bids, while unrevealed r1_lot_1_s1_a STILL remains locked!
    await assertSucceeds(getDoc(doc(anon(), 'auctions/sealed1/sealedBids/r1_lot_2_s1_a')));
    await assertSucceeds(getDoc(doc(anon(), 'auctions/sealed1/sealedBids/r1_lot_2_s1_b')));
    await assertSucceeds(getDoc(doc(vDb, 'auctions/sealed1/sealedBids/r1_lot_2_s1_b')));
    await assertSucceeds(getDoc(doc(aDb, 'auctions/sealed1/sealedBids/r1_lot_2_s1_a')));
    await assertFails(getDoc(doc(anon(), 'auctions/sealed1/sealedBids/r1_lot_1_s1_a')));

    // Admin full-team auto-pass: allowed ONLY with amount: null when team is full (non-null rejected).
    const fullLot = { ...sealedLot, id: 'r1_lot_3', playerId: 'p4', sealedKey: 'r1_lot_3_s1', sealedSubmitted: { a: true, b: false } };
    const adm = admin();
    const badAdminBid = writeBatch(adm);
    badAdminBid.set(doc(adm, 'auctions/sealed1/sealedBids/r1_lot_3_s1_a'), { lotId: 'r1_lot_3', subRound: 1, team: 'a', amount: 50, at: 14 });
    badAdminBid.update(doc(adm, 'auctions/sealed1'), {
      lotSeq: 3,
      teams: { a: { ...sealedAuction.teams.a, picks: ['p3', 'p5'] }, b: sealedAuction.teams.b },
      currentLot: fullLot,
      updatedAt: 14,
    });
    await assertFails(badAdminBid.commit());

    const goodAdminPass = writeBatch(adm);
    goodAdminPass.set(doc(adm, 'auctions/sealed1/sealedBids/r1_lot_3_s1_a'), { lotId: 'r1_lot_3', subRound: 1, team: 'a', amount: null, at: 15 });
    goodAdminPass.update(doc(adm, 'auctions/sealed1'), {
      lotSeq: 3,
      teams: { a: { ...sealedAuction.teams.a, picks: ['p3', 'p5'] }, b: sealedAuction.teams.b },
      currentLot: fullLot,
      updatedAt: 15,
    });
    await assertSucceeds(goodAdminPass.commit());

    // Admin can only list sealedBids for cleanup after finalizing or deleting the auction.
    await assertFails(getDocs(collection(adm, 'auctions/sealed1/sealedBids')));
    await assertSucceeds(updateDoc(doc(adm, 'auctions/sealed1'), { status: 'finalized', currentLot: null, updatedAt: 16 }));
    await assertSucceeds(getDocs(collection(adm, 'auctions/sealed1/sealedBids')));
  });

  it('enforces public group listing, super-admin creation, cross-group isolation, archived read-only, and subcollection auctions', async () => {
    const owner = () => env.authenticatedContext('owner', { email: 'owner@example.com', email_verified: true }).firestore();
    const chennaiAdmin = () => env.authenticatedContext('cadmin', { email: 'chennai-admin@example.com', email_verified: true }).firestore();
    const chennaiCapA = () => env.authenticatedContext('ccapa', { email: 'karthik@example.com', email_verified: true }).firestore();
    const chennaiCapB = () => env.authenticatedContext('ccapb', { email: 'priya@example.com', email_verified: true }).firestore();

    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'superAdmins/owner@example.com'), { addedAt: 1 });
    });

    // superAdmins list is private (each user can check own entry; only superAdmins can list or modify).
    await assertFails(getDocs(collection(anon(), 'superAdmins')));
    await assertFails(getDocs(collection(admin(), 'superAdmins')));
    await assertSucceeds(getDoc(doc(admin(), 'superAdmins/admin@example.com')));
    await assertSucceeds(getDocs(collection(owner(), 'superAdmins')));
    await assertFails(setDoc(doc(admin(), 'superAdmins/admin@example.com'), { addedAt: 2 }));

    // Non-superAdmins cannot create groups, though everyone can list /groups for the group switcher.
    const chennaiMeta = { name: 'Chennai', storage: 'subcollection', archived: false, createdAt: 100, createdBy: 'owner@example.com' };
    await assertFails(setDoc(doc(admin(), 'groups/chennai'), chennaiMeta));
    await assertFails(setDoc(doc(viewer(), 'groups/chennai'), chennaiMeta));
    await assertSucceeds(getDocs(collection(anon(), 'groups')));
    await assertSucceeds(getDocs(collection(admin(), 'groups')));

    // Reserved/malformed slugs and wrong storage types are rejected even for super-admins.
    await assertFails(setDoc(doc(owner(), 'groups/sessions'), chennaiMeta));
    await assertFails(setDoc(doc(owner(), 'groups/groups'), chennaiMeta));
    await assertFails(setDoc(doc(owner(), 'groups/Chennai'), chennaiMeta));
    await assertFails(setDoc(doc(owner(), 'groups/chennai'), { ...chennaiMeta, storage: 'root' }));

    // Super-admin bootstraps Chennai + config + history + initial admin in one atomic batch.
    const oDb = owner();
    const createBatch = writeBatch(oDb);
    createBatch.set(doc(oDb, 'groups/chennai'), chennaiMeta);
    createBatch.set(doc(oDb, 'groups/chennai/meta/config'), { groupName: 'Chennai', pointsToWin: 21 });
    createBatch.set(doc(oDb, 'groups/chennai/meta/history'), { sessions: {} });
    createBatch.set(doc(oDb, 'groups/chennai/admins/chennai-admin@example.com'), { addedAt: 100 });
    await assertSucceeds(createBatch.commit());

    // Everyone can read and list /groups for the header switcher, while only super-admins can update/delete them.
    await assertSucceeds(getDoc(doc(anon(), 'groups/chennai')));
    await assertSucceeds(getDocs(collection(anon(), 'groups')));
    await assertSucceeds(getDocs(collection(chennaiAdmin(), 'groups')));
    await assertSucceeds(getDocs(collection(oDb, 'groups')));
    await assertFails(updateDoc(doc(chennaiAdmin(), 'groups/chennai'), { name: 'Hijacked' }));
    await assertFails(deleteDoc(doc(chennaiAdmin(), 'groups/chennai')));

    // Chennai admin can manage Chennai players, sessions, events, links, and admins — NOT Bangalore!
    const cDb = chennaiAdmin();
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/players/cp1'), { name: 'Karthik', level: 4, active: true }));
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/players/cp2'), { name: 'Priya', level: 4, active: true }));
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/links/karthik@example.com'), { playerId: 'cp1', addedAt: 101 }));
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/links/priya@example.com'), { playerId: 'cp2', addedAt: 101 }));
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/events/ce1'), { date: '2026-12-20', status: 'planned', rsvps: {} }));

    // Cross-group isolation: Chennai admin cannot write or read private Bangalore collections.
    await assertFails(setDoc(doc(cDb, 'players/hacked'), { name: 'Hacked', level: 3, active: true }));
    await assertFails(getDocs(collection(cDb, 'admins')));
    await assertFails(getDocs(collection(cDb, 'trash')));
    await assertFails(getDocs(collection(cDb, 'links')));

    // Cross-group isolation: Bangalore admin cannot write or read private Chennai collections.
    await assertFails(setDoc(doc(admin(), 'groups/chennai/players/hacked'), { name: 'Hacked', level: 3, active: true }));
    await assertFails(getDocs(collection(admin(), 'groups/chennai/admins')));
    await assertFails(getDocs(collection(admin(), 'groups/chennai/trash')));
    await assertFails(getDocs(collection(admin(), 'groups/chennai/links')));

    // Cross-group player link isolation: Vikram (linked in Bangalore) cannot edit Chennai player cp1 or RSVP there,
    // while the same email linked in Chennai works independently!
    await assertFails(updateDoc(doc(vikram(), 'groups/chennai/players/cp1'), { bio: 'wrong group' }));
    await assertFails(updateDoc(doc(vikram(), 'groups/chennai/events/ce1'), { 'rsvps.p1': { status: 'in', at: Date.now() } }));
    await assertSucceeds(updateDoc(doc(chennaiCapA(), 'groups/chennai/players/cp1'), { bio: 'Chennai smasher' }));
    await assertSucceeds(updateDoc(doc(chennaiCapA(), 'groups/chennai/events/ce1'), { 'rsvps.cp1': { status: 'in', at: Date.now() } }));
    // Same Google account (vikram@example.com) can claim a profile in Chennai independently of Bangalore!
    await assertSucceeds(setDoc(doc(vikram(), 'groups/chennai/claims/vikram@example.com'), { playerId: 'cp2', name: 'Vikram', at: Date.now() }));
    await assertSucceeds(deleteDoc(doc(cDb, 'groups/chennai/claims/vikram@example.com')));

    // Subcollection sealed-bid auction in Chennai: captains bid, and even super-admin cannot peek before reveal!
    const cLot = {
      id: 'cr1_lot_1',
      playerId: 'cp3',
      basePrice: 50,
      phase: 'bidding',
      subRound: 1,
      sealedKey: 'cr1_lot_1_s1',
      currentBid: null,
      highestBidder: null,
      bids: [],
      passed: { a: false, b: false },
      minBid: 50,
      sealedSubmitted: { a: false, b: false },
      winner: null,
      finalAmount: null,
      settledBy: null,
      tiedAt: null,
    };
    await assertSucceeds(
      setDoc(doc(cDb, 'groups/chennai/auctions/ct1'), {
        tournamentId: 'ct1',
        runId: 'cr1',
        status: 'live',
        mode: 'sealed',
        order: 'rating',
        defaultBasePrice: 50,
        minBasePrice: 50,
        minIncrement: 10,
        targetPicks: 2,
        round: 1,
        lotSeq: 1,
        teams: {
          a: { name: 'A', color: 'blue', captainId: 'cp1', startPurse: 300, purse: 300, picks: [] },
          b: { name: 'B', color: 'orange', captainId: 'cp2', startPurse: 300, purse: 300, picks: [] },
        },
        basePrices: { cp3: 50, cp4: 50 },
        queue: ['cp4'],
        unsold: [],
        sales: [],
        commonPlayers: [],
        revealedKeys: [],
        currentLot: cLot,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const capADb = chennaiCapA();
    const capABatch = writeBatch(capADb);
    capABatch.set(doc(capADb, 'groups/chennai/auctions/ct1/sealedBids/cr1_lot_1_s1_a'), { lotId: 'cr1_lot_1', subRound: 1, team: 'a', amount: 120, at: 10 });
    capABatch.update(doc(capADb, 'groups/chennai/auctions/ct1'), {
      currentLot: { ...cLot, sealedSubmitted: { a: true, b: false } },
      updatedAt: 10,
    });
    await assertSucceeds(capABatch.commit());
    // Neither Chennai admin, Captain B, nor super-admin can read unrevealed sealed bid or forge reveal!
    await assertFails(getDoc(doc(cDb, 'groups/chennai/auctions/ct1/sealedBids/cr1_lot_1_s1_a')));
    await assertFails(getDoc(doc(oDb, 'groups/chennai/auctions/ct1/sealedBids/cr1_lot_1_s1_a')));
    await assertFails(getDoc(doc(chennaiCapB(), 'groups/chennai/auctions/ct1/sealedBids/cr1_lot_1_s1_a')));
    await assertFails(updateDoc(doc(oDb, 'groups/chennai/auctions/ct1'), { revealedKeys: ['cr1_lot_1_s1'], updatedAt: 11 }));

    // Super-admin support access works on active Chennai (e.g. adding a recovery admin).
    await assertSucceeds(setDoc(doc(oDb, 'groups/chennai/admins/recovery@example.com'), { addedAt: 105 }));

    // Archiving Chennai makes it strictly read-only for everyone while keeping reads + admin backup reads working.
    await assertSucceeds(updateDoc(doc(oDb, 'groups/chennai'), { archived: true }));
    await assertSucceeds(getDoc(doc(anon(), 'groups/chennai/players/cp1')));
    await assertSucceeds(getDocs(collection(cDb, 'groups/chennai/admins'))); // backups still readable
    await assertFails(setDoc(doc(cDb, 'groups/chennai/players/cp9'), { name: 'Blocked', level: 3, active: true }));
    await assertFails(updateDoc(doc(chennaiCapA(), 'groups/chennai/players/cp1'), { bio: 'Blocked while archived' }));
    await assertFails(updateDoc(doc(chennaiCapA(), 'groups/chennai/events/ce1'), { 'rsvps.cp1': { status: 'out', at: Date.now() } }));
    await assertFails(setDoc(doc(oDb, 'groups/chennai/players/cp9'), { name: 'Blocked even for owner', level: 3, active: true }));

    // Unarchiving restores writes.
    await assertSucceeds(updateDoc(doc(oDb, 'groups/chennai'), { archived: false }));
    await assertSucceeds(setDoc(doc(cDb, 'groups/chennai/players/cp9'), { name: 'Back Online', level: 3, active: true }));

    // Archiving Bangalore (root group) makes root collections read-only too, and Bangalore can never be deleted.
    await assertSucceeds(setDoc(doc(oDb, 'groups/bangalore'), { name: 'Bangalore', storage: 'root', archived: true, createdAt: 1 }));
    await assertFails(setDoc(doc(admin(), 'players/blocked-blr'), { name: 'Blocked', level: 3, active: true }));
    await assertFails(updateDoc(doc(vikram(), 'players/p1'), { bio: 'Blocked' }));
    await assertFails(deleteDoc(doc(oDb, 'groups/bangalore')));
    await assertSucceeds(updateDoc(doc(oDb, 'groups/bangalore'), { archived: false }));
    await assertSucceeds(setDoc(doc(admin(), 'players/unblocked-blr'), { name: 'Active Again', level: 3, active: true }));

    // Super-admin can clean up & delete an empty subcollection group (even if archived).
    const testBatch = writeBatch(oDb);
    testBatch.set(doc(oDb, 'groups/test-club'), { name: 'Test Club', storage: 'subcollection', archived: false, createdAt: 200 });
    testBatch.set(doc(oDb, 'groups/test-club/meta/config'), { groupName: 'Test Club', pointsToWin: 21 });
    testBatch.set(doc(oDb, 'groups/test-club/admins/t@example.com'), { addedAt: 200 });
    await assertSucceeds(testBatch.commit());
    await assertSucceeds(updateDoc(doc(oDb, 'groups/test-club'), { archived: true }));
    await assertSucceeds(deleteDoc(doc(oDb, 'groups/test-club/meta/config')));
    await assertSucceeds(deleteDoc(doc(oDb, 'groups/test-club/admins/t@example.com')));
    await assertSucceeds(deleteDoc(doc(oDb, 'groups/test-club')));
  });
});
