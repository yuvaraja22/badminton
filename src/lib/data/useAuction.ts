import { useCallback, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Auction, SealedBidDoc, TeamKey } from '../types';
import { useGroup } from './context';
import { toAuction, toSealedBid } from './convert';
import { groupRefs } from './groupScope';

interface AuctionState {
  key: string | undefined;
  auction: Auction | null;
  wasCancelled: boolean;
  error: string | null;
}

/** Live listener for one tournament's auction document (only subscribed on tournament/auction pages). */
export function useAuction(tournamentId: string | undefined, enabled = true) {
  const { group } = useGroup();
  const key = tournamentId ? `${group.slug}:${tournamentId}` : undefined;
  const [state, setState] = useState<AuctionState>({ key: undefined, auction: null, wasCancelled: false, error: null });

  useEffect(() => {
    if (!tournamentId || !key || !enabled) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.auctions, tournamentId),
      (snap) =>
        setState((prev) => {
          const next = snap.exists() ? toAuction(snap.id, snap.data()) : null;
          const prevActive = prev.key === key && prev.auction && (prev.auction.status === 'live' || prev.auction.status === 'paused');
          const nextActive = Boolean(next && (next.status === 'live' || next.status === 'paused'));
          return {
            key,
            auction: next,
            wasCancelled: nextActive ? false : Boolean((prev.key === key && prev.wasCancelled) || (prevActive && !next)),
            error: null,
          };
        }),
      (e) => setState({ key, auction: null, wasCancelled: false, error: e.message }),
    );
  }, [tournamentId, key, enabled, group.slug, group.storage]);

  if (!enabled || !key) return { auction: null, loading: false, wasCancelled: false, error: null };
  const current = state.key === key;
  return {
    auction: current ? state.auction : null,
    loading: !current,
    wasCancelled: current ? state.wasCancelled : false,
    error: current ? state.error : null,
  };
}

interface SealedState {
  key: string | null;
  bids: Record<TeamKey, SealedBidDoc | null>;
  loaded: Record<TeamKey, boolean>;
  error: string | null;
}

const EMPTY_SEALED: SealedState = { key: null, bids: { a: null, b: null }, loaded: { a: false, b: false }, error: null };

/**
 * Subscribe to the private/revealed sealed bids for the current lot sub-round.
 * - Depends only on primitive lot keys (never the whole `lot` object) to avoid listener churn.
 * - While phase == 'bidding': ONLY subscribes to `myCaptainTeam`'s own doc once submitted.
 * - Once phase == 'revealed': subscribes to BOTH teams' docs and exposes error + retry on failures.
 */
export function useSealedLotBids(auction: Auction | null, myCaptainTeam: TeamKey | null) {
  const { group } = useGroup();
  const [state, setState] = useState<SealedState>(EMPTY_SEALED);
  const [attempt, setAttempt] = useState(0);

  const lot = auction?.mode === 'sealed' ? auction.currentLot : null;
  const auctionId = auction?.id ?? null;
  const lotSealedKey = lot?.sealedKey ?? null;
  const sealedKey = auctionId && lotSealedKey ? `${group.slug}/${auctionId}/${lotSealedKey}` : null;
  const phase = lot?.phase ?? null;
  const submittedA = lot?.sealedSubmitted.a ?? false;
  const submittedB = lot?.sealedSubmitted.b ?? false;

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!auctionId || !lotSealedKey || !sealedKey) return;
    const teamsToWatch: TeamKey[] = [];
    if (phase === 'revealed') {
      teamsToWatch.push('a', 'b');
    } else if (phase === 'bidding' && myCaptainTeam) {
      if ((myCaptainTeam === 'a' && submittedA) || (myCaptainTeam === 'b' && submittedB)) {
        teamsToWatch.push(myCaptainTeam);
      }
    }
    if (!teamsToWatch.length) return;

    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubs = teamsToWatch.map((team) =>
      onSnapshot(
        refs.sealedBidDoc(auctionId, `${lotSealedKey}_${team}`),
        (snap) => {
          const parsed = snap.exists() ? toSealedBid(snap.data()) : null;
          setState((prev) => {
            const base = prev.key === sealedKey ? prev : { key: sealedKey, bids: { a: null, b: null }, loaded: { a: false, b: false }, error: null };
            return {
              key: sealedKey,
              bids: { ...base.bids, [team]: parsed },
              loaded: { ...base.loaded, [team]: true },
              error: null,
            };
          });
        },
        (e) => {
          // On a split-second reveal transition, retry automatically once; otherwise surface the error.
          if (attempt === 0 && e.code === 'permission-denied' && phase === 'revealed') {
            if (!retryTimer) retryTimer = setTimeout(() => setAttempt((a) => a + 1), 350);
            return;
          }
          setState((prev) => {
            const base = prev.key === sealedKey ? prev : { key: sealedKey, bids: { a: null, b: null }, loaded: { a: false, b: false }, error: null };
            return { ...base, error: e.message || "Couldn't load revealed bids." };
          });
        },
      ),
    );
    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      unsubs.forEach((u) => u());
    };
  }, [auctionId, lotSealedKey, sealedKey, phase, myCaptainTeam, submittedA, submittedB, attempt, group.slug, group.storage]);

  const current = sealedKey !== null && state.key === sealedKey;
  return {
    bids: current ? state.bids : { a: null, b: null },
    loaded: current ? state.loaded : { a: false, b: false },
    bothLoaded: current && state.loaded.a && state.loaded.b,
    error: current ? state.error : null,
    retry,
  };
}
