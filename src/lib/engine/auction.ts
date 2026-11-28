import type {
  Auction,
  AuctionMode,
  AuctionOrder,
  AuctionTeamState,
  CurrentLot,
  LotSettlement,
  PlayerId,
  TeamColor,
  TeamKey,
  TournamentTeam,
} from '../types';

export const TEAM_KEYS: TeamKey[] = ['a', 'b'];

export function otherTeam(team: TeamKey): TeamKey {
  return team === 'a' ? 'b' : 'a';
}

export function remainingSpots(auction: Pick<Auction, 'targetPicks' | 'teams'>, team: TeamKey): number {
  return Math.max(0, auction.targetPicks - auction.teams[team].picks.length);
}

export function isTeamFull(auction: Pick<Auction, 'targetPicks' | 'teams'>, team: TeamKey): boolean {
  return remainingSpots(auction, team) === 0;
}

export function bothTeamsFull(auction: Pick<Auction, 'targetPicks' | 'teams'>): boolean {
  return isTeamFull(auction, 'a') && isTeamFull(auction, 'b');
}

export function basePriceOf(auction: Pick<Auction, 'basePrices' | 'defaultBasePrice'>, playerId: PlayerId): number {
  return auction.basePrices[playerId] ?? auction.defaultBasePrice;
}

/** Unassigned players in queue and unsold, optionally excluding the player currently on the block. */
export function remainingPoolIds(auction: Pick<Auction, 'queue' | 'unsold'>, excludePlayerId?: PlayerId): PlayerId[] {
  const seen = new Set<PlayerId>();
  const out: PlayerId[] = [];
  for (const id of [...auction.queue, ...auction.unsold]) {
    if (id === excludePlayerId || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Lowest base price among remaining unassigned players (used as a tight reserve floor in security rules). */
export function minRemainingBasePrice(
  auction: Pick<Auction, 'queue' | 'unsold' | 'basePrices' | 'defaultBasePrice'>,
  excludePlayerId?: PlayerId,
): number {
  const ids = remainingPoolIds(auction, excludePlayerId);
  if (ids.length === 0) return auction.defaultBasePrice;
  let min = Infinity;
  for (const id of ids) {
    const p = basePriceOf(auction, id);
    if (p < min) min = p;
  }
  return Number.isFinite(min) ? min : auction.defaultBasePrice;
}

/**
 * Budget a captain must keep in reserve so they can still afford their remaining spots after
 * buying the current player (sum of the cheapest remaining base prices).
 */
export function reserveRequiredFor(
  auction: Pick<Auction, 'targetPicks' | 'teams' | 'queue' | 'unsold' | 'basePrices' | 'defaultBasePrice' | 'minBasePrice'>,
  team: TeamKey,
  currentPlayerId?: PlayerId,
): number {
  const spotsAfterThis = Math.max(0, remainingSpots(auction, team) - 1);
  if (spotsAfterThis === 0) return 0;
  const prices = remainingPoolIds(auction, currentPlayerId)
    .map((id) => basePriceOf(auction, id))
    .sort((a, b) => a - b);
  let reserve = 0;
  for (let i = 0; i < spotsAfterThis; i++) {
    reserve += i < prices.length ? prices[i] : auction.minBasePrice;
  }
  return reserve;
}

/** Maximum legal bid for `team` on the current lot (0 if their squad is already full). */
export function maxBidFor(
  auction: Pick<Auction, 'targetPicks' | 'teams' | 'queue' | 'unsold' | 'basePrices' | 'defaultBasePrice' | 'minBasePrice' | 'currentLot'>,
  team: TeamKey,
  currentPlayerId: PlayerId | undefined = auction.currentLot?.playerId,
): number {
  if (isTeamFull(auction, team)) return 0;
  return Math.max(0, auction.teams[team].purse - reserveRequiredFor(auction, team, currentPlayerId));
}

/** Minimum valid next bid for the currently active lot. */
export function minNextBid(auction: Pick<Auction, 'mode' | 'minIncrement' | 'defaultBasePrice' | 'currentLot'>): number {
  const lot = auction.currentLot;
  if (!lot) return auction.defaultBasePrice;
  if (auction.mode === 'sealed') return lot.minBid;
  return lot.currentBid === null ? lot.basePrice : lot.currentBid + auction.minIncrement;
}

/** Suggested quick-bid buttons (filtered to what this captain can legally afford). */
export function quickBidAmounts(auction: Auction, team: TeamKey): number[] {
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') return [];
  const min = minNextBid(auction);
  const max = maxBidFor(auction, team, lot.playerId);
  if (max < min) return [];
  const inc = Math.max(1, auction.minIncrement);
  const candidates =
    auction.mode === 'open' && lot.currentBid !== null
      ? [lot.currentBid + inc, lot.currentBid + inc * 2, lot.currentBid + inc * 5]
      : [min, min + inc, min + inc * 2, min + inc * 5];
  const out: number[] = [];
  for (const c of candidates) {
    if (c >= min && c <= max && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Order the pool for auction start or a re-auction pass. */
export function orderPool(
  playerIds: PlayerId[],
  order: AuctionOrder,
  strengthOf: (id: PlayerId) => number,
  nameOf: (id: PlayerId) => string,
  rand: () => number = Math.random,
): PlayerId[] {
  const ids = [...playerIds];
  if (order === 'rating') {
    return ids.sort((a, b) => strengthOf(b) - strengthOf(a) || nameOf(a).localeCompare(nameOf(b)));
  }
  if (order === 'manual') {
    return ids.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }
  // Fisher-Yates shuffle for 'random'.
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export interface CreateAuctionInput {
  tournamentId: string;
  /** Optional unique run prefix (defaults to `r${now}`). */
  runId?: string;
  mode: AuctionMode;
  order: AuctionOrder;
  defaultBasePrice: number;
  minIncrement: number;
  teams: Record<
    TeamKey,
    {
      name: string | null;
      color: TeamColor;
      captainId: PlayerId;
      startPurse: number;
    }
  >;
  pool: PlayerId[];
  /** Optional individual base price overrides (defaults to defaultBasePrice). */
  basePriceOverrides?: Record<PlayerId, number>;
  /** Optional players pre-assigned to both teams (excluded from bidding). */
  commonPlayers?: PlayerId[];
  strengthOf: (id: PlayerId) => number;
  nameOf: (id: PlayerId) => string;
  now?: number;
  rand?: () => number;
}

/** Validate setup inputs and build a fresh Auction document (without its id). */
export function buildInitialAuction(input: CreateAuctionInput): Omit<Auction, 'id'> {
  const { tournamentId, mode, order, defaultBasePrice, minIncrement, teams } = input;
  if (!teams.a.captainId || !teams.b.captainId) throw new Error('Pick a captain for both teams.');
  if (teams.a.captainId === teams.b.captainId) throw new Error('The two teams need different captains.');
  if (!Number.isInteger(defaultBasePrice) || defaultBasePrice < 0) throw new Error('Base price must be a whole number (0 or more).');
  if (!Number.isInteger(minIncrement) || minIncrement < 1) throw new Error('Bid increment must be at least 1.');

  const captainSet = new Set([teams.a.captainId, teams.b.captainId]);
  const commonPlayers = [...new Set(input.commonPlayers ?? [])].filter((id) => !captainSet.has(id));
  const commonSet = new Set(commonPlayers);
  const pool = [...new Set(input.pool)].filter((id) => !captainSet.has(id) && !commonSet.has(id));
  if (pool.length < 2) throw new Error('Add at least 2 players to the bidding pool.');

  const basePrices: Record<PlayerId, number> = {};
  for (const id of pool) {
    const override = input.basePriceOverrides?.[id];
    const price = override !== undefined ? override : defaultBasePrice;
    if (!Number.isInteger(price) || price < 0) throw new Error('Player base prices must be whole numbers (0 or more).');
    basePrices[id] = price;
  }

  const targetPicks = Math.floor(pool.length / 2);
  const sortedPrices = Object.values(basePrices).sort((a, b) => a - b);
  const minBasePrice = sortedPrices[0] ?? defaultBasePrice;
  const minNeededPerTeam = sortedPrices.slice(0, targetPicks).reduce((s, x) => s + x, 0);
  const minNeededCombined = sortedPrices.slice(0, targetPicks * 2).reduce((s, x) => s + x, 0);

  const builtTeams = {} as Record<TeamKey, AuctionTeamState>;
  for (const k of TEAM_KEYS) {
    const startPurse = teams[k].startPurse;
    if (!Number.isInteger(startPurse) || startPurse < 0) throw new Error('Starting purse must be a whole number.');
    if (startPurse < minNeededPerTeam) {
      throw new Error(`Starting purse (${startPurse}) is too low to fill ${targetPicks} spots (needs at least ${minNeededPerTeam}).`);
    }
    builtTeams[k] = {
      name: teams[k].name?.trim() || null,
      color: teams[k].color,
      captainId: teams[k].captainId,
      startPurse,
      purse: startPurse,
      picks: [],
    };
  }
  if (builtTeams.a.startPurse + builtTeams.b.startPurse < minNeededCombined) {
    throw new Error(
      `Combined starting purses (${builtTeams.a.startPurse + builtTeams.b.startPurse}) are too low to fill ${targetPicks * 2} spots (needs at least ${minNeededCombined}).`,
    );
  }

  const queue = orderPool(pool, order, input.strengthOf, input.nameOf, input.rand);
  const now = input.now ?? Date.now();
  const runId = input.runId?.trim() || `r${now}`;

  return {
    tournamentId,
    runId,
    status: 'live',
    mode,
    order,
    defaultBasePrice,
    minBasePrice,
    minIncrement,
    targetPicks,
    round: 1,
    lotSeq: 0,
    teams: builtTeams,
    basePrices,
    queue,
    unsold: [],
    sales: [],
    commonPlayers,
    revealedKeys: [],
    currentLot: null,
    createdAt: now,
    updatedAt: now,
  };
}

function requireLive(auction: Auction) {
  if (auction.status === 'paused') throw new Error('Auction is paused. Resume it first.');
  if (auction.status !== 'live') throw new Error('Auction has already ended.');
}

function requireNotFinalized(auction: Auction) {
  if (auction.status === 'finalized') throw new Error('Auction is already finalized.');
}

/** Validate a captain's bid in Open Ascending mode. Returns an error message or null if legal. */
export function validateOpenBid(auction: Auction, team: TeamKey, amount: number): string | null {
  if (auction.status !== 'live') return auction.status === 'paused' ? 'Auction is paused.' : 'Auction has ended.';
  if (auction.mode !== 'open') return 'This auction uses sealed bids.';
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') return 'No player is open for bidding right now.';
  if (isTeamFull(auction, team)) return 'Your squad is already full.';
  if (lot.passed[team]) return 'You already passed on this player.';
  if (lot.highestBidder === team) return 'You already hold the highest bid.';
  if (!Number.isInteger(amount)) return 'Bid must be a whole number.';
  const min = minNextBid(auction);
  if (amount < min) return `Bid must be at least ${min}.`;
  const max = maxBidFor(auction, team, lot.playerId);
  if (amount > max) return `Maximum legal bid is ${max} (keeping budget for remaining spots).`;
  return null;
}

/** Validate a captain's sealed bid (or null for Pass). Returns an error message or null if legal. */
export function validateSealedBid(auction: Auction, team: TeamKey, amount: number | null): string | null {
  if (auction.status !== 'live') return auction.status === 'paused' ? 'Auction is paused.' : 'Auction has ended.';
  if (auction.mode !== 'sealed') return 'This auction uses open bidding.';
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') return 'No player is open for bidding right now.';
  if (lot.sealedSubmitted[team]) return 'You already locked in your bid for this round.';
  if (amount === null) return null;
  if (isTeamFull(auction, team)) return 'Your squad is already full.';
  if (!Number.isInteger(amount)) return 'Bid must be a whole number.';
  if (amount < lot.minBid) return `Bid must be at least ${lot.minBid}.`;
  const max = maxBidFor(auction, team, lot.playerId);
  if (amount > max) return `Maximum legal bid is ${max} (keeping budget for remaining spots).`;
  return null;
}

export type SealedResolution =
  | { outcome: 'sold'; winner: TeamKey; amount: number }
  | { outcome: 'tie'; amount: number }
  | { outcome: 'tie_deadlock'; amount: number }
  | { outcome: 'unsold' };

/** Compute the outcome of a revealed sealed-bid sub-round. */
export function resolveSealedBids(bidA: number | null, bidB: number | null, priorTiedAt: number | null): SealedResolution {
  if (bidA === null && bidB === null) {
    return priorTiedAt !== null ? { outcome: 'tie_deadlock', amount: priorTiedAt } : { outcome: 'unsold' };
  }
  if (bidA !== null && (bidB === null || bidA > bidB)) return { outcome: 'sold', winner: 'a', amount: bidA };
  if (bidB !== null && (bidA === null || bidB > bidA)) return { outcome: 'sold', winner: 'b', amount: bidB };
  return { outcome: 'tie', amount: bidA! };
}

function recordSale(
  auction: Auction,
  team: TeamKey,
  playerId: PlayerId,
  amount: number,
  lotPatch: Partial<CurrentLot>,
  now: number,
  settledBy: LotSettlement = 'bid',
): Auction {
  const lot = auction.currentLot!;
  const teamState = auction.teams[team];
  return {
    ...auction,
    teams: {
      ...auction.teams,
      [team]: {
        ...teamState,
        purse: teamState.purse - amount,
        picks: [...teamState.picks, playerId],
      },
    },
    sales: [...auction.sales, { playerId, team, amount, round: auction.round, at: now }],
    currentLot: {
      ...lot,
      ...lotPatch,
      phase: 'sold',
      winner: team,
      finalAmount: amount,
      settledBy,
    },
    updatedAt: now,
  };
}

/** Put `playerId` (from queue) on the auction block. */
export function openLot(auction: Auction, playerId: PlayerId, now = Date.now()): Auction {
  requireLive(auction);
  if (bothTeamsFull(auction)) throw new Error('Both teams are already full.');
  if (auction.currentLot && (auction.currentLot.phase === 'bidding' || auction.currentLot.phase === 'revealed')) {
    throw new Error('Finish the current player before opening the next one.');
  }
  if (!auction.queue.includes(playerId)) throw new Error('That player is not in the current queue.');

  const nextSeq = auction.lotSeq + 1;
  const lotId = `${auction.runId}_lot_${nextSeq}`;
  const basePrice = basePriceOf(auction, playerId);
  const fullA = isTeamFull(auction, 'a');
  const fullB = isTeamFull(auction, 'b');
  const nextQueue = auction.queue.filter((id) => id !== playerId);

  const lot: CurrentLot = {
    id: lotId,
    playerId,
    basePrice,
    phase: 'bidding',
    subRound: 1,
    sealedKey: `${lotId}_s1`,
    currentBid: null,
    highestBidder: null,
    bids: [],
    passed: auction.mode === 'open' ? { a: fullA, b: fullB } : { a: false, b: false },
    minBid: basePrice,
    sealedSubmitted: auction.mode === 'sealed' ? { a: fullA, b: fullB } : { a: false, b: false },
    winner: null,
    finalAmount: null,
    settledBy: null,
    tiedAt: null,
  };

  return {
    ...auction,
    lotSeq: nextSeq,
    queue: nextQueue,
    // Keep minBasePrice aligned with the remaining unassigned pool (excluding this lot) so security rules stay tight.
    minBasePrice: minRemainingBasePrice({ ...auction, queue: nextQueue }),
    currentLot: lot,
    updatedAt: now,
  };
}

/** Apply a captain's bid in Open Ascending mode (auto-sells if opponent already passed/is full). */
export function applyOpenBid(auction: Auction, team: TeamKey, amount: number, now = Date.now()): Auction {
  const err = validateOpenBid(auction, team, amount);
  if (err) throw new Error(err);
  const lot = auction.currentLot!;
  const other = otherTeam(team);
  const nextBids = [...lot.bids, { team, amount, at: now }];

  if (lot.passed[other] || isTeamFull(auction, other)) {
    return recordSale(auction, team, lot.playerId, amount, { currentBid: amount, highestBidder: team, bids: nextBids }, now, 'bid');
  }

  return {
    ...auction,
    currentLot: {
      ...lot,
      currentBid: amount,
      highestBidder: team,
      bids: nextBids,
    },
    updatedAt: now,
  };
}

/** Apply a captain tapping Pass in Open Ascending mode. */
export function applyOpenPass(auction: Auction, team: TeamKey, now = Date.now()): Auction {
  requireLive(auction);
  if (auction.mode !== 'open') throw new Error('This auction uses sealed bids.');
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') throw new Error('No player is open for bidding right now.');
  if (lot.passed[team]) throw new Error('You already passed on this player.');
  if (lot.highestBidder === team) throw new Error('You hold the highest bid and cannot pass.');

  const other = otherTeam(team);
  const passed = { ...lot.passed, [team]: true };

  // Opponent holds the leading bid → instant sale.
  if (lot.highestBidder === other && lot.currentBid !== null) {
    return recordSale(auction, other, lot.playerId, lot.currentBid, { passed }, now, 'bid');
  }

  // Neither has bid, and opponent already passed → instant unsold.
  if (lot.passed[other]) {
    return {
      ...auction,
      unsold: [...auction.unsold, lot.playerId],
      currentLot: { ...lot, passed, phase: 'unsold', settledBy: null },
      updatedAt: now,
    };
  }

  // Neither has bid yet; opponent still gets a chance to buy at base price or pass.
  return {
    ...auction,
    currentLot: { ...lot, passed },
    updatedAt: now,
  };
}

/** Admin gavel: sell the current Open Ascending lot to the current highest bidder. */
export function applyAdminSell(auction: Auction, now = Date.now()): Auction {
  requireLive(auction);
  if (auction.mode !== 'open') throw new Error('Use Reveal settlement for sealed bids.');
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') throw new Error('No active lot to sell.');
  if (!lot.highestBidder || lot.currentBid === null) throw new Error('Nobody has bid on this player yet.');
  return recordSale(auction, lot.highestBidder, lot.playerId, lot.currentBid, {}, now, 'bid');
}

/** Admin gavel: mark the current lot Unsold (only when no bids exist in open mode). */
export function applyAdminUnsold(auction: Auction, now = Date.now()): Auction {
  requireLive(auction);
  const lot = auction.currentLot;
  if (!lot || (lot.phase !== 'bidding' && lot.phase !== 'revealed')) throw new Error('No active lot to mark unsold.');
  if (auction.mode === 'open' && lot.highestBidder !== null) throw new Error('Undo the current bid first or sell to the highest bidder.');
  return {
    ...auction,
    unsold: [...auction.unsold, lot.playerId],
    currentLot: { ...lot, phase: 'unsold', winner: null, finalAmount: null, settledBy: null },
    updatedAt: now,
  };
}

/** Admin safety net: undo the most recent bid on the current Open Ascending lot. */
export function applyUndoLastBid(auction: Auction, now = Date.now()): Auction {
  requireNotFinalized(auction);
  if (auction.mode !== 'open') throw new Error('Undo bid only applies to open bidding.');
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding' || lot.bids.length === 0) throw new Error('There is no bid to undo.');
  const nextBids = lot.bids.slice(0, -1);
  const prev = nextBids[nextBids.length - 1] ?? null;
  return {
    ...auction,
    currentLot: {
      ...lot,
      bids: nextBids,
      currentBid: prev ? prev.amount : null,
      highestBidder: prev ? prev.team : null,
    },
    updatedAt: now,
  };
}

/**
 * Admin safety net: undo the most recent sale, refund the team's purse, and put the player back
 * at the front of the queue for re-auctioning.
 */
export function applyUndoLastSale(auction: Auction, now = Date.now()): Auction {
  requireNotFinalized(auction);
  if (auction.sales.length === 0) throw new Error('No sales to undo yet.');
  const last = auction.sales[auction.sales.length - 1];
  const teamState = auction.teams[last.team];
  // Remove the last occurrence of last.playerId from picks.
  const idx = teamState.picks.lastIndexOf(last.playerId);
  const nextPicks = idx >= 0 ? [...teamState.picks.slice(0, idx), ...teamState.picks.slice(idx + 1)] : teamState.picks;

  // If another player is currently mid-lot (bidding/revealed), return them to queue so nothing is lost.
  const queuePrefix: PlayerId[] = [last.playerId];
  const lot = auction.currentLot;
  if (lot && (lot.phase === 'bidding' || lot.phase === 'revealed') && lot.playerId !== last.playerId) {
    queuePrefix.push(lot.playerId);
  }
  const restQueue = auction.queue.filter((id) => !queuePrefix.includes(id));
  const nextQueue = [...queuePrefix, ...restQueue];

  return {
    ...auction,
    teams: {
      ...auction.teams,
      [last.team]: {
        ...teamState,
        purse: teamState.purse + last.amount,
        picks: nextPicks,
      },
    },
    sales: auction.sales.slice(0, -1),
    queue: nextQueue,
    minBasePrice: minRemainingBasePrice({ ...auction, queue: nextQueue }),
    currentLot: null,
    updatedAt: now,
  };
}

/** Mark a captain's sealed bid as submitted; auto-flips to 'revealed' and records revealedKey once both are in. */
export function applySealedSubmission(auction: Auction, team: TeamKey, now = Date.now()): Auction {
  requireLive(auction);
  if (auction.mode !== 'sealed') throw new Error('This auction uses open bidding.');
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'bidding') throw new Error('No player is open for sealed bidding.');
  if (lot.sealedSubmitted[team]) throw new Error('You already locked in your bid.');

  const sealedSubmitted = { ...lot.sealedSubmitted, [team]: true };
  const bothIn = sealedSubmitted.a && sealedSubmitted.b;
  const revealedKeys =
    bothIn && !auction.revealedKeys.includes(lot.sealedKey)
      ? [...auction.revealedKeys, lot.sealedKey]
      : auction.revealedKeys;

  return {
    ...auction,
    revealedKeys,
    currentLot: {
      ...lot,
      sealedSubmitted,
      phase: bothIn ? 'revealed' : 'bidding',
    },
    updatedAt: now,
  };
}

/** Admin settles a revealed sealed lot (award winner or mark unsold). */
export function applySealedSettle(
  auction: Auction,
  decision: { kind: 'sold'; team: TeamKey; amount: number; settledBy?: LotSettlement } | { kind: 'unsold' },
  now = Date.now(),
): Auction {
  requireLive(auction);
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'revealed') throw new Error('This lot has not been revealed yet.');
  if (decision.kind === 'unsold') {
    return {
      ...auction,
      unsold: [...auction.unsold, lot.playerId],
      currentLot: { ...lot, phase: 'unsold', winner: null, finalAmount: null, settledBy: null },
      updatedAt: now,
    };
  }
  if (isTeamFull(auction, decision.team)) throw new Error('That team is already full.');
  if (decision.amount > auction.teams[decision.team].purse) throw new Error('That team does not have enough purse.');
  return recordSale(auction, decision.team, lot.playerId, decision.amount, {}, now, decision.settledBy ?? 'bid');
}

/** Open an instant sealed tie-breaker sub-round strictly above `tiedAmount`. */
export function applyStartSealedTieBreaker(auction: Auction, tiedAmount: number, now = Date.now()): Auction {
  requireLive(auction);
  const lot = auction.currentLot;
  if (!lot || lot.phase !== 'revealed') throw new Error('Can only start a tie-breaker after bids are revealed.');
  const nextSub = lot.subRound + 1;
  const fullA = isTeamFull(auction, 'a');
  const fullB = isTeamFull(auction, 'b');
  return {
    ...auction,
    currentLot: {
      ...lot,
      phase: 'bidding',
      subRound: nextSub,
      sealedKey: `${lot.id}_s${nextSub}`,
      minBid: tiedAmount + auction.minIncrement,
      tiedAt: tiedAmount,
      sealedSubmitted: { a: fullA, b: fullB },
      winner: null,
      finalAmount: null,
      settledBy: null,
    },
    updatedAt: now,
  };
}

/** Admin restarts the current bidding/revealed lot fresh (clears bids/sealed round). */
export function applyRedoCurrentLot(auction: Auction, now = Date.now()): Auction {
  requireLive(auction);
  const lot = auction.currentLot;
  if (!lot || (lot.phase !== 'bidding' && lot.phase !== 'revealed')) throw new Error('No active lot to redo.');
  const withBack: Auction = {
    ...auction,
    queue: [lot.playerId, ...auction.queue.filter((id) => id !== lot.playerId)],
    currentLot: null,
  };
  return openLot(withBack, lot.playerId, now);
}

/** Move unsold players back into the queue for a re-auction pass. */
export function applyStartReauctionRound(
  auction: Auction,
  strengthOf: (id: PlayerId) => number,
  nameOf: (id: PlayerId) => string,
  now = Date.now(),
  rand: () => number = Math.random,
): Auction {
  requireLive(auction);
  if (auction.unsold.length === 0) throw new Error('There are no unsold players to re-auction.');
  if (bothTeamsFull(auction)) throw new Error('Both teams are already full.');
  if (auction.currentLot && (auction.currentLot.phase === 'bidding' || auction.currentLot.phase === 'revealed')) {
    throw new Error('Finish the current player first.');
  }
  const nextQueue = orderPool(auction.unsold, auction.order, strengthOf, nameOf, rand);
  return {
    ...auction,
    round: auction.round + 1,
    queue: nextQueue,
    unsold: [],
    minBasePrice: minRemainingBasePrice({ ...auction, queue: nextQueue, unsold: [] }),
    currentLot: null,
    updatedAt: now,
  };
}

export type LeftoverSpot = TeamKey | 'both' | 'out';

/** Remaining unassigned players once bidding pauses/wraps up (queue + unsold). */
export function leftoverPlayers(auction: Pick<Auction, 'queue' | 'unsold'>): PlayerId[] {
  return remainingPoolIds(auction);
}

/** Build the final Tournament teams (captains + drafted picks + common players + leftover choices). */
export function buildFinalTeams(
  auction: Auction,
  leftoverAssignments: Record<PlayerId, LeftoverSpot> = {},
): Record<TeamKey, TournamentTeam> {
  const addUnique = (list: PlayerId[], id: PlayerId) => {
    if (!list.includes(id)) list.push(id);
  };
  const a: PlayerId[] = [auction.teams.a.captainId];
  const b: PlayerId[] = [auction.teams.b.captainId];

  for (const id of auction.teams.a.picks) addUnique(a, id);
  for (const id of auction.teams.b.picks) addUnique(b, id);
  for (const id of auction.commonPlayers) {
    addUnique(a, id);
    addUnique(b, id);
  }
  for (const id of leftoverPlayers(auction)) {
    const spot = leftoverAssignments[id] ?? 'out';
    if (spot === 'a' || spot === 'both') addUnique(a, id);
    if (spot === 'b' || spot === 'both') addUnique(b, id);
  }

  return {
    a: { name: auction.teams.a.name, color: auction.teams.a.color, players: a },
    b: { name: auction.teams.b.name, color: auction.teams.b.color, players: b },
  };
}
