export type PlayerId = string;
export type Team = [PlayerId, PlayerId];

export type Hand = 'left' | 'right';
export type CourtPosition = 'front' | 'back' | 'both';

export interface Player {
  id: PlayerId;
  name: string;
  /** Skill level 1–5.5 in 0.5 steps (Amateur Low … Professional High); default for new sessions. */
  level: number;
  active: boolean;
  /** Small inline JPEG data URL (no Firebase Storage needed). */
  photo?: string | null;
  /** Set by the player (once linked) or an admin. */
  bio?: string | null;
  hand?: Hand | null;
  position?: CourtPosition | null;
  racket?: string | null;
  /** A one-off visitor: plays and appears in session reports, but stays off the players list and leaderboards. */
  guest?: boolean;
  createdAt?: number;
}

/** Fields a linked player may change on their own profile (also enforced by firestore.rules). */
export type OwnProfileFields = Pick<Player, 'name' | 'photo' | 'bio' | 'hand' | 'position' | 'racket'>;

export const PROFILE_LIMITS = { name: 30, bio: 160, racket: 40 } as const;

export type RsvpStatus = 'in' | 'out';

export interface Rsvp {
  status: RsvpStatus;
  at: number;
  /** Friends this player is bringing along (they take spots too). */
  guests?: number;
}

/** Most guests one player can bring (also enforced by firestore.rules). */
export const MAX_GUESTS = 3;

/** A session or tournament the admins have scheduled; players RSVP before it starts. */
export interface PlannedSession {
  id: string;
  kind: 'session' | 'tournament';
  /** The tournament's name (sessions get their title when they start). */
  name: string | null;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) or null */
  time: string | null;
  note: string | null;
  status: 'planned' | 'started' | 'cancelled';
  /** What it became once started: the session's id, or the tournament's. */
  sessionId: string | null;
  rsvps: Record<PlayerId, Rsvp>;
  /** Most spots (players plus their guests); later answers go on a waitlist. null = no limit. */
  cap: number | null;
  /** 'weekly': the same session is planned again a week later once this one starts (or is skipped). */
  repeat: 'weekly' | null;
  createdAt?: number;
}

/** live = being played now, completed = final score, unfinished = stopped early (excluded from stats). */
export type MatchStatus = 'live' | 'completed' | 'unfinished';

/** A side of a game as written in a point-by-point log: Team 1 / Team A is 'A'. */
export type ServeSide = 'A' | 'B';

/** An admin keeping score or making a change: account id (to tell phones apart) and first name (to show). */
export interface ScorerInfo {
  id: string;
  name: string;
}

/** One line of a session's or tournament's change history: who changed which result, and when. */
export interface EditEntry {
  at: number;
  /** First name of the admin who made the change. */
  by: string;
  uid: string;
  /** Match number (session) or schedule position (tournament); null for the whole event. */
  match: number | null;
  text: string;
}

export interface Match {
  id: string;
  number: number;
  teamA: Team;
  teamB: Team;
  scoreA: number | null;
  scoreB: number | null;
  status: MatchStatus;
  /** Players who were available when the match was created (used for fair-share accounting). */
  available: PlayerId[];
  /** One letter per point ("A" or "B") when scored live; empty or absent when the score was typed in. */
  log?: string;
  /** Points at the start of the log that were typed in, not scored live. */
  typedPoints?: number;
  /** Who is scoring it live: a soft lock so two phones don't score the same match. */
  scorer?: (ScorerInfo & { at: number }) | null;
  /** Which side served first (for the serve indicator); null when nobody said. */
  firstServe?: ServeSide | null;
  createdAt?: number;
  completedAt?: number | null;
}

export type AttendeeStatus = 'available' | 'resting' | 'left';

/** Matches (inclusive, by number) a player is credited for as if present ("Catch up"). */
export interface CatchUpWindow {
  from: number;
  to: number;
}

export interface Attendee {
  level: number;
  status: AttendeeStatus;
  /** Highest match number that existed when the status last changed. */
  since: number;
  catchUp: CatchUpWindow[];
  /** Display order within the session. */
  order: number;
  /** An admin set this level for the session: balance by it instead of the player's skill rating. */
  levelOverride?: boolean;
}

export interface Lineup {
  teamA: Team;
  teamB: Team;
}

export type SessionStatus = 'live' | 'completed';

export interface Session {
  id: string;
  /** Local date, YYYY-MM-DD. */
  date: string;
  title: string;
  status: SessionStatus;
  pointsToWin: number;
  attendees: Record<PlayerId, Attendee>;
  matches: Record<string, Match>;
  /** Admin's manual lineup for the next match, or null to use the scheduler's suggestion. */
  nextPick: Lineup | null;
  /** Cycles through alternative suggestions for the next match. */
  shuffle: number;
  /** Saved (possibly edited) takeaways; null means "generate automatically". */
  takeaways: string[] | null;
  playerIds: PlayerId[];
  /** Who changed which result, oldest first. */
  edits: EditEntry[];
  createdAt?: number;
  updatedAt?: number;
  completedAt?: number | null;
}

/** Compact copy of a completed session, stored in meta/history so all-time stats cost one read. */
export interface HistoryMatch {
  n: number;
  /** Each side's players: two for doubles, one for singles (tournaments). */
  a: PlayerId[];
  b: PlayerId[];
  sa: number | null;
  sb: number | null;
  /** true when the match was stopped early. */
  u?: boolean;
  /** Points to win this game, when it differs from the session's (e.g. a tournament match cut to 15). */
  p?: number;
}

export interface HistorySession {
  /** Absent for sessions; 'tournament' for a finished team tournament counted in the stats. */
  kind?: 'tournament';
  date: string;
  title: string;
  pointsToWin: number;
  players: PlayerId[];
  levels: Record<PlayerId, number>;
  m: HistoryMatch[];
}

export interface AppConfig {
  /** Starts each session's title, followed by its date, e.g. "Badminton · Sun, Oct 11". */
  groupName: string;
  pointsToWin: number;
}

export const DEFAULT_CONFIG: AppConfig = {
  groupName: 'Badminton',
  pointsToWin: 21,
};

/** A single game in a normalized form, shared by every stats calculation. */
export interface GameRecord {
  sessionId: string;
  date: string;
  number: number;
  /** Two players for doubles, one for singles. */
  teamA: PlayerId[];
  teamB: PlayerId[];
  scoreA: number | null;
  scoreB: number | null;
  status: MatchStatus;
  /** Points to win this game when it differs from its session's. */
  pointsToWin?: number;
}

// ---------------------------------------------------------------- team tournaments

/** The two sides of a team tournament. */
export type TeamKey = 'a' | 'b';
export type TeamColor = 'blue' | 'orange' | 'green' | 'purple' | 'red' | 'teal';

export interface TournamentTeam {
  /** Optional; shown as "Team A" / "Team B" when empty. */
  name: string | null;
  color: TeamColor;
  /** A common player (plays for either side, chosen per match) is in both teams' lists. */
  players: PlayerId[];
}

export type MatchKind = 'doubles' | 'singles';

/** Most courts a tournament can run in parallel. */
export const MAX_COURTS = 6;
/** Max length of a custom court label (e.g. "Court 4"). */
export const MAX_COURT_NAME = 20;

export type TournamentMatchStatus = 'scheduled' | 'live' | 'completed';

export interface TournamentMatch {
  id: string;
  /** Position in the schedule, 1-based (shown as M01, M02…). */
  order: number;
  /** 1-based court number this match is assigned to (1 for single-court tournaments). */
  court: number;
  kind: MatchKind;
  /** Team A's players in this match (one for singles, two for doubles), and Team B's. */
  a: PlayerId[];
  b: PlayerId[];
  /** Tentative start, HH:MM (24h). */
  time: string | null;
  status: TournamentMatchStatus;
  scoreA: number;
  scoreB: number;
  /** One letter per point ("A" or "B") when scored live; drives Undo. Empty when the score was typed in. */
  log: string;
  /** Points at the start of the log that were typed in, not scored live (a typed-in score reopened in the scorer). */
  typedPoints: number;
  /** Who scored it last and when: a soft lock so two phones don't score the same match. */
  scorer: (ScorerInfo & { at: number }) | null;
  /** This game's target when it was changed (e.g. 15 or 10); null means the tournament's 21. */
  pointsToWin: number | null;
  maxPoints: number | null;
  /** Which side served first (for the serve indicator); null when nobody said. */
  firstServe: ServeSide | null;
  startedAt: number | null;
  completedAt: number | null;
}

export type TournamentStatus = 'upcoming' | 'live' | 'completed';

export interface Tournament {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  status: TournamentStatus;
  /** Number of courts running in parallel (1–6; 1 for single-court tournaments). */
  courts: number;
  /** Optional custom court labels keyed by 1-based court number (e.g. { "1": "Court 4" }); empty falls back to "Court N". */
  courtNames: Record<string, string>;
  /** Every match is one game to pointsToWin, won by 2 points, capped at maxPoints. */
  pointsToWin: number;
  maxPoints: number;
  teams: Record<TeamKey, TournamentTeam>;
  /** Auto-fill for match times: when the first match starts and the minutes per match. */
  schedule: { start: string | null; minutes: number };
  matches: Record<string, TournamentMatch>;
  /** Players who said they're in when the tournament was planned (listed first when picking teams). */
  invited: PlayerId[];
  /** Who changed which result, oldest first. */
  edits: EditEntry[];
  createdAt?: number;
  updatedAt?: number;
}

// ---------------------------------------------------------------- player auction

export type AuctionMode = 'open' | 'sealed';
export type AuctionOrder = 'random' | 'rating' | 'manual';
export type AuctionStatus = 'live' | 'paused' | 'finalized';

export interface AuctionTeamState {
  name: string | null;
  color: TeamColor;
  /** Playing captain (placed on the team for free before bidding starts). */
  captainId: PlayerId;
  startPurse: number;
  purse: number;
  /** Players bought in the auction (captain is separate). */
  picks: PlayerId[];
}

export interface OpenBidEntry {
  team: TeamKey;
  amount: number;
  at: number;
}

export interface AuctionSale {
  playerId: PlayerId;
  team: TeamKey;
  amount: number;
  /** Pass number (1 = first pass, 2+ = re-auction pass). */
  round: number;
  at: number;
}

export type LotPhase = 'bidding' | 'revealed' | 'sold' | 'unsold';
export type LotSettlement = 'bid' | 'coin' | 'award';

export interface CurrentLot {
  /** Unique id per lot attempt (e.g. "r1732700000_lot_1"), so sealed bids never collide across runs or undos. */
  id: string;
  playerId: PlayerId;
  basePrice: number;
  phase: LotPhase;
  /** Sub-round for sealed tie-breaker re-bids (starts at 1). */
  subRound: number;
  /** Key prefix for sealed bid docs in this sub-round: `${id}_s${subRound}`. */
  sealedKey: string;
  /** Open mode: highest bid so far, or null before the first bid. */
  currentBid: number | null;
  highestBidder: TeamKey | null;
  bids: OpenBidEntry[];
  /** Open mode: whether each team has tapped Pass on this lot (or started squad-full). */
  passed: Record<TeamKey, boolean>;
  /** Sealed mode: minimum valid bid for this sub-round. */
  minBid: number;
  /** Sealed mode: whether each team has locked in their bid for this sub-round. */
  sealedSubmitted: Record<TeamKey, boolean>;
  /** If this lot ended in a sale, who won, for how much, and how it settled. */
  winner: TeamKey | null;
  finalAmount: number | null;
  settledBy: LotSettlement | null;
  /** Set during a sealed tie-breaker to the amount both captains tied at. */
  tiedAt: number | null;
}

/** Live player auction attached to a Team Tournament (stored at auctions/{tournamentId}). */
export interface Auction {
  id: string;
  tournamentId: string;
  /** Unique prefix per auction run so sealedBids docs never collide with prior cancelled/finalized runs. */
  runId: string;
  status: AuctionStatus;
  mode: AuctionMode;
  order: AuctionOrder;
  defaultBasePrice: number;
  /** Lowest base price across remaining unassigned players, kept tight for security-rule reserve checks. */
  minBasePrice: number;
  minIncrement: number;
  /** Equal number of drafted players per team: floor(poolSize / 2). */
  targetPicks: number;
  /** Pass number (1 = main pool, 2+ = unsold re-auction pass). */
  round: number;
  /** Monotonic lot counter so every opened lot has a unique id. */
  lotSeq: number;
  teams: Record<TeamKey, AuctionTeamState>;
  /** Base price for every player in the auction pool. */
  basePrices: Record<PlayerId, number>;
  /** Players remaining to go on the block in the current round. */
  queue: PlayerId[];
  /** Players passed by both teams in the current pass. */
  unsold: PlayerId[];
  /** Completed purchases in chronological order (supports undo last sale). */
  sales: AuctionSale[];
  /** Players marked as common ("Both teams") up front. */
  commonPlayers: PlayerId[];
  /** Sealed-bid keys that legitimately reached 'revealed' (drives strict read secrecy in firestore.rules). */
  revealedKeys: string[];
  currentLot: CurrentLot | null;
  createdAt: number;
  updatedAt: number;
}

/** Private per-captain sealed bid stored at auctions/{tournamentId}/sealedBids/{sealedKey}_{team}. */
export interface SealedBidDoc {
  lotId: string;
  subRound: number;
  team: TeamKey;
  /** Integer bid amount (>= minBid, <= maxBid), or null when the captain chose Pass. */
  amount: number | null;
  at: number;
}

// ---------------------------------------------------------------- admin

/** A deleted session or tournament, kept for 30 days so it can be restored. */
export interface TrashEntry {
  id: string;
  kind: 'session' | 'tournament';
  title: string;
  date: string;
  /** The document as it was, without its id. */
  data: Record<string, unknown>;
  deletedAt: number;
  deletedBy: string;
}

/** Someone signed in with Google asking to be linked to a player profile ("This is me"). */
export interface LinkClaim {
  /** Their Google email (the document id). */
  email: string;
  playerId: PlayerId;
  /** Their Google display name, to help the admin recognise them. */
  name: string;
  at: number;
}

// ---------------------------------------------------------------- groups

/** Where a group's Firestore collections live: root (default group) or under /groups/{slug}/. */
export type GroupStorage = 'root' | 'subcollection';

/** Metadata document for a badminton group (stored at /groups/{slug}). */
export interface GroupMeta {
  slug: string;
  name: string;
  storage: GroupStorage;
  archived: boolean;
  createdAt: number;
  createdBy?: string;
}

