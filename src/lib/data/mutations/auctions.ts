import { deleteDoc, doc, getDocs, runTransaction, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { newId } from '../../ids';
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
  buildFinalTeams,
  buildInitialAuction,
  isTeamFull,
  openLot,
  TEAM_KEYS,
  validateSealedBid,
  type CreateAuctionInput,
  type LeftoverSpot,
} from '../../engine/auction';
import type { Auction, LotSettlement, PlayerId, SealedBidDoc, TeamKey } from '../../types';
import { toAuction } from '../convert';
import { groupRefs, tracked, type GroupTarget } from './core';

const auctionRef = (id: string, target?: GroupTarget) => doc(groupRefs(target).auctions, id);
const sealedBidsCol = (auctionId: string, target?: GroupTarget) => groupRefs(target).sealedBids(auctionId);
const sealedBidRef = (auctionId: string, sealedKey: string, team: TeamKey, target?: GroupTarget) =>
  groupRefs(target).sealedBidDoc(auctionId, `${sealedKey}_${team}`);

/** Delete every sealedBids doc under an auction in <= 450-op chunks (caller must delete/finalize parent first). */
export async function cleanupAuctionSealedBids(auctionId: string, target?: GroupTarget): Promise<void> {
  const snap = await getDocs(sealedBidsCol(auctionId, target));
  if (snap.empty) return;
  const CHUNK = 450;
  for (let i = 0; i < snap.docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const d of snap.docs.slice(i, i + CHUNK)) batch.delete(d.ref);
    await batch.commit();
  }
}

/**
 * Create (or replace an archived) live player auction for a tournament.
 * Uses a fresh unique runId so lot keys can never collide across runs, and cleans up old sealedBids.
 */
export async function createAuction(input: CreateAuctionInput): Promise<void> {
  const target = groupRefs().target;
  const data = buildInitialAuction({ ...input, runId: input.runId ?? newId() });
  await tracked(
    (async () => {
      // deleteDoc succeeds even when no doc exists, unlocking list+cleanup on any old sealedBids.
      await deleteDoc(auctionRef(input.tournamentId, target));
      await cleanupAuctionSealedBids(input.tournamentId, target);
      await setDoc(auctionRef(input.tournamentId, target), data);
    })(),
  );
}

/** Open the next player on the auction block (also writes an auto-pass sealed doc if one team is full). */
export async function openAuctionLot(auctionId: string, playerId: PlayerId): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const now = Date.now();
      const next = openLot(cur, playerId, now);
      const lot = next.currentLot!;
      tx.update(ref, {
        lotSeq: next.lotSeq,
        queue: next.queue,
        minBasePrice: next.minBasePrice,
        currentLot: lot,
        updatedAt: next.updatedAt,
      });
      if (next.mode === 'sealed') {
        for (const k of TEAM_KEYS) {
          if (isTeamFull(next, k)) {
            const passDoc: SealedBidDoc = { lotId: lot.id, subRound: lot.subRound, team: k, amount: null, at: now };
            tx.set(sealedBidRef(auctionId, lot.sealedKey, k, target), passDoc);
          }
        }
      }
    }),
  );
}

/** Captain places a bid in Open Ascending mode (transaction prevents concurrent overwrite races). */
export async function placeOpenBid(auctionId: string, team: TeamKey, amount: number): Promise<Auction> {
  const target = groupRefs().target;
  return tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const next = applyOpenBid(cur, team, amount, Date.now());
      const patch: Record<string, unknown> = { currentLot: next.currentLot, updatedAt: next.updatedAt };
      if (next.currentLot?.phase === 'sold') {
        patch.teams = next.teams;
        patch.sales = next.sales;
      }
      tx.update(ref, patch);
      return next;
    }),
  );
}

/** Captain taps Pass in Open Ascending mode (sells immediately to leader, or marks Unsold if both passed). */
export async function passOpenLot(auctionId: string, team: TeamKey): Promise<Auction> {
  const target = groupRefs().target;
  return tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const next = applyOpenPass(cur, team, Date.now());
      const patch: Record<string, unknown> = { currentLot: next.currentLot, updatedAt: next.updatedAt };
      if (next.currentLot?.phase === 'sold') {
        patch.teams = next.teams;
        patch.sales = next.sales;
      } else if (next.currentLot?.phase === 'unsold') {
        patch.unsold = next.unsold;
      }
      tx.update(ref, patch);
      return next;
    }),
  );
}

/** Admin gavel: sell the current Open Ascending lot to the highest bidder. */
export async function adminSellLot(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const next = applyAdminSell(toAuction(snap.id, snap.data()), Date.now());
      tx.update(ref, {
        currentLot: next.currentLot,
        teams: next.teams,
        sales: next.sales,
        updatedAt: next.updatedAt,
      });
    }),
  );
}

/** Admin gavel: mark the current lot Unsold (deletes any unrevealed sealed bids if interrupting sealed bidding). */
export async function adminUnsoldLot(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const next = applyAdminUnsold(cur, Date.now());
      if (cur.mode === 'sealed' && cur.currentLot?.phase === 'bidding') {
        for (const k of TEAM_KEYS) tx.delete(sealedBidRef(auctionId, cur.currentLot.sealedKey, k, target));
      }
      tx.update(ref, {
        currentLot: next.currentLot,
        unsold: next.unsold,
        updatedAt: next.updatedAt,
      });
    }),
  );
}

/**
 * Captain submits a private sealed bid (or null to Pass).
 * Atomically creates sealedBids/{sealedKey}_{team} and updates auctions/{id}; the second captain's
 * submission automatically flips currentLot.phase to 'revealed' and appends sealedKey to revealedKeys.
 */
export async function submitSealedBid(auctionId: string, team: TeamKey, amount: number | null): Promise<Auction> {
  const target = groupRefs().target;
  return tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const err = validateSealedBid(cur, team, amount);
      if (err) throw new Error(err);
      const now = Date.now();
      const lot = cur.currentLot!;
      const next = applySealedSubmission(cur, team, now);
      const bidDoc: SealedBidDoc = {
        lotId: lot.id,
        subRound: lot.subRound,
        team,
        amount,
        at: now,
      };
      tx.set(sealedBidRef(auctionId, lot.sealedKey, team, target), bidDoc);
      const patch: Record<string, unknown> = {
        currentLot: next.currentLot,
        updatedAt: next.updatedAt,
      };
      if (next.currentLot?.phase === 'revealed') {
        patch.revealedKeys = next.revealedKeys;
      }
      tx.update(ref, patch);
      return next;
    }),
  );
}

/** Admin settles a revealed sealed lot (award to winner / coin-flip winner, or mark Unsold). */
export async function adminSettleSealedLot(
  auctionId: string,
  decision: { kind: 'sold'; team: TeamKey; amount: number; settledBy?: LotSettlement } | { kind: 'unsold' },
  nextPlayerId?: PlayerId | null,
): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const now = Date.now();
      let next = applySealedSettle(toAuction(snap.id, snap.data()), decision, now);
      if (nextPlayerId) {
        next = openLot(next, nextPlayerId, now + 1);
      }
      tx.update(ref, {
        lotSeq: next.lotSeq,
        queue: next.queue,
        minBasePrice: next.minBasePrice,
        teams: next.teams,
        sales: next.sales,
        unsold: next.unsold,
        currentLot: next.currentLot,
        updatedAt: next.updatedAt,
      });
      if (nextPlayerId && next.mode === 'sealed' && next.currentLot) {
        const lot = next.currentLot;
        for (const k of TEAM_KEYS) {
          if (isTeamFull(next, k)) {
            const passDoc: SealedBidDoc = { lotId: lot.id, subRound: lot.subRound, team: k, amount: null, at: now + 1 };
            tx.set(sealedBidRef(auctionId, lot.sealedKey, k, target), passDoc);
          }
        }
      }
    }),
  );
}

/** Admin starts an instant sealed tie-breaker sub-round strictly above `tiedAmount`. */
export async function adminStartTieBreaker(auctionId: string, tiedAmount: number): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const now = Date.now();
      const next = applyStartSealedTieBreaker(toAuction(snap.id, snap.data()), tiedAmount, now);
      const lot = next.currentLot!;
      tx.update(ref, { currentLot: lot, updatedAt: next.updatedAt });
      for (const k of TEAM_KEYS) {
        if (isTeamFull(next, k)) {
          const passDoc: SealedBidDoc = { lotId: lot.id, subRound: lot.subRound, team: k, amount: null, at: now };
          tx.set(sealedBidRef(auctionId, lot.sealedKey, k, target), passDoc);
        }
      }
    }),
  );
}

/** Admin restarts the current bidding/revealed lot fresh (deletes any unrevealed sealed bids atomically). */
export async function adminRedoCurrentLot(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const now = Date.now();
      const next = applyRedoCurrentLot(cur, now);
      const lot = next.currentLot!;
      if (cur.mode === 'sealed' && cur.currentLot?.phase === 'bidding') {
        for (const k of TEAM_KEYS) tx.delete(sealedBidRef(auctionId, cur.currentLot.sealedKey, k, target));
      }
      tx.update(ref, {
        lotSeq: next.lotSeq,
        queue: next.queue,
        minBasePrice: next.minBasePrice,
        currentLot: lot,
        updatedAt: next.updatedAt,
      });
      if (next.mode === 'sealed') {
        for (const k of TEAM_KEYS) {
          if (isTeamFull(next, k)) {
            const passDoc: SealedBidDoc = { lotId: lot.id, subRound: lot.subRound, team: k, amount: null, at: now };
            tx.set(sealedBidRef(auctionId, lot.sealedKey, k, target), passDoc);
          }
        }
      }
    }),
  );
}

/** Admin safety net: undo the last open bid on the active lot. */
export async function adminUndoLastBid(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const next = applyUndoLastBid(toAuction(snap.id, snap.data()), Date.now());
      tx.update(ref, { currentLot: next.currentLot, updatedAt: next.updatedAt });
    }),
  );
}

/** Admin safety net: undo the last sale, refund purse, re-queue player, and scrub any interrupted unrevealed sealed bids. */
export async function adminUndoLastSale(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      const next = applyUndoLastSale(cur, Date.now());
      if (cur.mode === 'sealed' && cur.currentLot?.phase === 'bidding') {
        for (const k of TEAM_KEYS) tx.delete(sealedBidRef(auctionId, cur.currentLot.sealedKey, k, target));
      }
      tx.update(ref, {
        teams: next.teams,
        sales: next.sales,
        queue: next.queue,
        minBasePrice: next.minBasePrice,
        currentLot: next.currentLot,
        updatedAt: next.updatedAt,
      });
    }),
  );
}

/** Move unsold players back into the queue for a re-auction round. */
export async function adminStartReauctionRound(
  auctionId: string,
  strengthOf: (id: PlayerId) => number,
  nameOf: (id: PlayerId) => string,
): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const next = applyStartReauctionRound(toAuction(snap.id, snap.data()), strengthOf, nameOf, Date.now());
      tx.update(ref, {
        round: next.round,
        queue: next.queue,
        unsold: next.unsold,
        minBasePrice: next.minBasePrice,
        currentLot: next.currentLot,
        updatedAt: next.updatedAt,
      });
    }),
  );
}

/** Transactionally clear a finished Sold/Unsold lot banner (never drops an active bidding/revealed lot). */
export async function adminDismissLotBanner(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      if (cur.status === 'finalized') throw new Error('Auction is already finalized.');
      if (!cur.currentLot) return;
      if (cur.currentLot.phase !== 'sold' && cur.currentLot.phase !== 'unsold') {
        throw new Error('Another lot is already active.');
      }
      tx.update(ref, { currentLot: null, updatedAt: Date.now() });
    }),
  );
}

/** Pause or resume an active auction (guarded against finalized auctions). */
export async function adminSetAuctionStatus(auctionId: string, status: 'live' | 'paused'): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    runTransaction(db, async (tx) => {
      const ref = auctionRef(auctionId, target);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Auction not found.');
      const cur = toAuction(snap.id, snap.data());
      if (cur.status === 'finalized') throw new Error('Auction is already finalized.');
      tx.update(ref, { status, updatedAt: Date.now() });
    }),
  );
}

/** Cancel the auction cleanly without changing the tournament's existing teams. */
export async function adminCancelAuction(auctionId: string): Promise<void> {
  const target = groupRefs().target;
  await tracked(
    (async () => {
      await deleteDoc(auctionRef(auctionId, target));
      await cleanupAuctionSealedBids(auctionId, target);
    })(),
  );
}

/**
 * Transactionally finalize the auction from the freshest server state: saves final Team A & Team B
 * rosters into the Tournament and marks the auction finalized so the tournament stays Teams-only.
 */
export async function adminFinalizeAuction(
  auctionId: string,
  leftoverAssignments: Record<PlayerId, LeftoverSpot>,
): Promise<void> {
  const refs = groupRefs();
  await tracked(
    runTransaction(db, async (tx) => {
      const aRef = doc(refs.auctions, auctionId);
      const aSnap = await tx.get(aRef);
      if (!aSnap.exists()) throw new Error('Auction not found.');
      const fresh = toAuction(aSnap.id, aSnap.data());
      if (fresh.status === 'finalized') throw new Error('Auction is already finalized.');
      if (fresh.currentLot && (fresh.currentLot.phase === 'bidding' || fresh.currentLot.phase === 'revealed')) {
        throw new Error('Finish the active player before finalizing teams.');
      }
      const tRef = doc(refs.tournaments, fresh.tournamentId);
      const tSnap = await tx.get(tRef);
      if (!tSnap.exists()) throw new Error('Tournament not found.');
      if (tSnap.data().status === 'completed') throw new Error('Cannot overwrite teams on a completed tournament.');

      const teams = buildFinalTeams(fresh, leftoverAssignments);
      if (!teams.a.players.length || !teams.b.players.length) {
        throw new Error('Each team needs at least one player.');
      }
      const now = Date.now();
      tx.update(tRef, { teams, updatedAt: now });
      tx.update(aRef, { status: 'finalized', currentLot: null, updatedAt: now });
    }),
  );
}
