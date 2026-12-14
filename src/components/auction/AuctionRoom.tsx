import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Check,
  Coins,
  Crown,
  Dices,
  Gavel,
  Hand,
  Link2,
  Lock,
  MoreVertical,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  SkipForward,
  Trash2,
  Undo2,
  Users,
} from 'lucide-react';
import { useHoldUpdates } from '../../lib/appUpdate';
import { cn } from '../../lib/cn';
import { useAuth, useData, useGroup } from '../../lib/data/context';
import {
  adminCancelAuction,
  adminDismissLotBanner,
  adminFinalizeAuction,
  adminRedoCurrentLot,
  adminSellLot,
  adminSetAuctionStatus,
  adminSettleSealedLot,
  adminStartReauctionRound,
  adminStartTieBreaker,
  adminUndoLastBid,
  adminUndoLastSale,
  adminUnsoldLot,
  openAuctionLot,
  passOpenLot,
  placeOpenBid,
  submitSealedBid,
} from '../../lib/data/mutations';
import { useSealedLotBids } from '../../lib/data/useAuction';
import {
  basePriceOf,
  bothTeamsFull,
  buildFinalTeams,
  isTeamFull,
  leftoverPlayers,
  maxBidFor,
  minNextBid,
  otherTeam,
  quickBidAmounts,
  resolveSealedBids,
  TEAM_KEYS,
  type LeftoverSpot,
} from '../../lib/engine/auction';
import { establishedLevel } from '../../lib/engine/rating';
import { oneDecimal } from '../../lib/format';
import { levelName } from '../../lib/levels';
import { shareLink } from '../../lib/share';
import { TEAM_COLORS } from '../../lib/teamColors';
import { toast } from '../../lib/toast';
import type { Auction, CurrentLot, PlayerId, SealedBidDoc, TeamKey, Tournament } from '../../lib/types';
import { Avatar } from '../ui/Avatar';
import { Badge, LiveDot } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader, Notice, Spinner } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Field';
import { Menu } from '../ui/Menu';
import { Segmented } from '../ui/Segmented';
import { ScoutingCard } from './ScoutingCard';

type BottomTab = 'rosters' | 'pool' | 'sales';

const aTeamName = (a: Auction, k: TeamKey) => a.teams[k].name?.trim() || (k === 'a' ? 'Team A' : 'Team B');
const aTeamFill = (a: Auction, k: TeamKey) => TEAM_COLORS[a.teams[k].color]?.fill ?? TEAM_COLORS[k === 'a' ? 'blue' : 'orange'].fill;

function PurseScoreboard({ auction, myCaptainTeam }: { auction: Auction; myCaptainTeam: TeamKey | null }) {
  const { nameOf } = useData();
  return (
    <div className="grid grid-cols-2 gap-1.5 overflow-hidden rounded-[1.25rem]">
      {TEAM_KEYS.map((k) => {
        const team = auction.teams[k];
        const fill = aTeamFill(auction, k);
        const full = isTeamFull(auction, k);
        const max = maxBidFor(auction, k);
        const isMe = myCaptainTeam === k;
        return (
          <div
            key={k}
            className="flex flex-col justify-between rounded-[1.15rem] px-3.5 py-3 text-white shadow-[0_10px_24px_-14px_rgb(0_0_0/0.45)]"
            style={{ background: `repeating-linear-gradient(${k === 'a' ? 115 : 65}deg, rgb(255 255 255 / 0.07) 0 9px, transparent 9px 18px), ${fill}` }}
          >
            <div className="flex items-start justify-between gap-1.5">
              <div className="min-w-0">
                <p className="truncate font-bold tracking-tight leading-tight">{aTeamName(auction, k)}</p>
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs opacity-85">
                  <Crown size={11} className="shrink-0" /> {nameOf(team.captainId)}
                </p>
              </div>
              {isMe && (
                <span className="shrink-0 rounded-full bg-volt px-2 py-0.5 text-[10px] font-bold tracking-wide text-volt-ink uppercase">You</span>
              )}
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <span className="font-score tabular text-[2.4rem] leading-none font-black" aria-label={`Remaining purse ${team.purse}`}>
                {team.purse}
              </span>
              <span className="text-right text-[11px] leading-tight font-semibold opacity-90">
                {full ? (
                  <span className="rounded-full bg-black/25 px-2 py-0.5">Squad full</span>
                ) : (
                  <>
                    <span className="block">
                      {team.picks.length}/{auction.targetPicks} picks
                    </span>
                    <span className="block opacity-80">Max {max}</span>
                  </>
                )}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Keyed per lot+phase so customBid resets automatically when the lot changes. */
function OpenCaptainControls({
  auction,
  lot,
  team,
  busy,
  onBid,
  onPass,
}: {
  auction: Auction;
  lot: CurrentLot;
  team: TeamKey;
  busy: string | null;
  onBid: (amount: number) => void;
  onPass: () => void;
}) {
  const [customBid, setCustomBid] = useState('');
  const minBid = minNextBid(auction);
  const myMaxBid = maxBidFor(auction, team);
  const quickAmounts = quickBidAmounts(auction, team);
  const other = otherTeam(team);

  const submitCustom = () => {
    if (busy !== null) return;
    const raw = customBid.trim();
    if (!raw) return;
    const amt = Number(raw);
    if (!Number.isInteger(amt)) return toast('Enter a whole number.', 'error');
    onBid(amt);
    setCustomBid('');
  };

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface-2/50 p-3.5">
      {auction.status === 'paused' ? (
        <p className="text-center text-sm text-muted">Bidding resumes when the admin unpauses.</p>
      ) : isTeamFull(auction, team) ? (
        <p className="text-center text-sm font-semibold text-muted">
          Your squad is full ({auction.targetPicks}/{auction.targetPicks}).
        </p>
      ) : lot.passed[team] ? (
        <p className="text-center text-sm font-semibold text-muted">You passed on this player.</p>
      ) : lot.highestBidder === team ? (
        <p className="text-center text-sm font-semibold text-good">
          You lead at {lot.currentBid} — waiting on {aTeamName(auction, other)}…
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Min bid: {minBid}</span>
            <span>Your max bid: {myMaxBid}</span>
          </div>
          {myMaxBid >= minBid ? (
            <>
              {quickAmounts.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {quickAmounts.map((amt, i) => (
                    <Button
                      key={amt}
                      variant={i === 0 ? 'primary' : 'secondary'}
                      className="touch-manipulation"
                      disabled={busy !== null}
                      onClick={() => onBid(amt)}
                    >
                      {lot.currentBid === null && i === 0 ? `Base ${amt}` : `${amt}`}
                    </Button>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={minBid}
                  max={myMaxBid}
                  disabled={busy !== null}
                  value={customBid}
                  onChange={(e) => setCustomBid(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submitCustom();
                    }
                  }}
                  placeholder={`Custom (${minBid}–${myMaxBid})`}
                  aria-label="Custom bid amount"
                />
                <Button variant="primary" disabled={busy !== null || !customBid.trim()} onClick={submitCustom}>
                  {busy === 'bid' ? 'Bidding…' : 'Bid'}
                </Button>
              </div>
            </>
          ) : (
            <Notice tone="warn">Not enough remaining budget to bid (max legal bid is {myMaxBid}).</Notice>
          )}
          <Button variant="danger" block className="touch-manipulation" disabled={busy !== null} onClick={onPass}>
            <Hand size={16} />{' '}
            {busy === 'pass'
              ? 'Passing…'
              : lot.highestBidder
                ? `Pass (sell to ${aTeamName(auction, lot.highestBidder)} for ${lot.currentBid})`
                : lot.passed[other]
                  ? 'Pass (mark Unsold)'
                  : 'Pass on this player'}
          </Button>
        </>
      )}
    </div>
  );
}

/** Keyed per lot+subRound+phase so customBid resets automatically on new lots and tie-breakers. */
function SealedCaptainControls({
  auction,
  lot,
  team,
  busy,
  myBid,
  myBidLoaded,
  onSubmit,
  onPass,
}: {
  auction: Auction;
  lot: CurrentLot;
  team: TeamKey;
  busy: string | null;
  myBid: SealedBidDoc | null;
  myBidLoaded: boolean;
  onSubmit: (amount: number) => void;
  onPass: () => void;
}) {
  const [customBid, setCustomBid] = useState('');
  const myMaxBid = maxBidFor(auction, team);
  const quickAmounts = quickBidAmounts(auction, team);
  const other = otherTeam(team);

  const submitCustom = () => {
    if (busy !== null) return;
    const raw = customBid.trim();
    if (!raw) return;
    const amt = Number(raw);
    if (!Number.isInteger(amt)) return toast('Enter a whole number.', 'error');
    onSubmit(amt);
    setCustomBid('');
  };

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface-2/50 p-3.5">
      {auction.status === 'paused' ? (
        <p className="text-center text-sm text-muted">Bidding resumes when the admin unpauses.</p>
      ) : lot.sealedSubmitted[team] ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <Lock size={16} className="shrink-0 text-primary-text" />
            <div className="text-sm">
              <p className="font-semibold">
                {myBidLoaded
                  ? myBid?.amount !== null && myBid?.amount !== undefined
                    ? `Your secret bid: ${myBid.amount}`
                    : 'You locked in: Pass'
                  : 'Your secret bid is locked in'}
              </p>
              <p className="text-xs text-muted">Hidden from everyone until {aTeamName(auction, other)} submits.</p>
            </div>
          </div>
        </div>
      ) : isTeamFull(auction, team) ? (
        <p className="text-center text-sm font-semibold text-muted">Your squad is full.</p>
      ) : (
        <>
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Lock size={12} /> Private sealed bid · min {lot.minBid}
            </span>
            <span>Your max: {myMaxBid}</span>
          </div>
          {myMaxBid >= lot.minBid ? (
            <>
              {quickAmounts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {quickAmounts.map((amt, i) => (
                    <button
                      key={amt}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => setCustomBid(String(amt))}
                      className={cn(
                        'h-9 touch-manipulation rounded-full border px-3.5 text-sm font-semibold transition disabled:opacity-45',
                        customBid === String(amt)
                          ? 'border-primary bg-primary text-primary-ink'
                          : 'border-line bg-surface text-ink hover:bg-surface-2',
                      )}
                    >
                      {i === 0 ? `Min ${amt}` : amt}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={lot.minBid}
                  max={myMaxBid}
                  disabled={busy !== null}
                  value={customBid}
                  onChange={(e) => setCustomBid(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submitCustom();
                    }
                  }}
                  placeholder={`Enter bid (${lot.minBid}–${myMaxBid})`}
                  aria-label="Secret bid amount"
                />
                <Button variant="primary" disabled={busy !== null || !customBid.trim()} onClick={submitCustom}>
                  <Lock size={15} /> {busy === 'sealed' ? 'Locking…' : 'Lock in'}
                </Button>
              </div>
            </>
          ) : (
            <Notice tone="warn">Your max legal bid ({myMaxBid}) is below the minimum ({lot.minBid}). You must pass this round.</Notice>
          )}
          <Button variant="secondary" block className="touch-manipulation" disabled={busy !== null} onClick={onPass}>
            <Hand size={16} /> {busy === 'sealedPass' ? 'Locking pass…' : 'Pass (no bid)'}
          </Button>
        </>
      )}
    </div>
  );
}

function FinalizePanel({
  auction,
  tournament,
  isAdmin,
  onBackToUnsold,
}: {
  auction: Auction;
  tournament: Tournament;
  isAdmin: boolean;
  onBackToUnsold?: () => void;
}) {
  const { nameOf, playersById } = useData();
  const { href } = useGroup();
  const navigate = useNavigate();
  const leftovers = useMemo(() => leftoverPlayers(auction), [auction]);
  const [spots, setSpots] = useState<Record<PlayerId, LeftoverSpot>>(() => {
    const init: Record<PlayerId, LeftoverSpot> = {};
    // When both teams are full and 1 odd player remains, default them to "Both teams" (common player).
    const defaultSpot: LeftoverSpot = bothTeamsFull(auction) && leftovers.length === 1 ? 'both' : 'out';
    for (const id of leftovers) init[id] = defaultSpot;
    return init;
  });
  const [saving, setSaving] = useState(false);

  const preview = useMemo(() => buildFinalTeams(auction, spots), [auction, spots]);

  const finish = async () => {
    setSaving(true);
    try {
      await adminFinalizeAuction(auction.id, spots);
      toast('Teams saved to tournament', 'success');
      navigate(href(`/tournaments/${tournament.id}?tab=teams`), { replace: true });
    } catch (e) {
      toast((e as Error).message, 'error');
      setSaving(false);
    }
  };

  return (
    <Card className="animate-rise overflow-hidden">
      <CardHeader
        title="Finalize teams"
        subtitle={
          leftovers.length
            ? 'Assign any remaining player (or mark an odd player as Both teams), then save the squads to the tournament.'
            : 'Both squads are complete. Review the teams and save them to the tournament.'
        }
      />
      <div className="space-y-4 p-4">
        {leftovers.length > 0 && isAdmin && (
          <div className="rounded-2xl border border-line bg-surface-2/60 p-3">
            <p className="kicker mb-2">Remaining player{leftovers.length === 1 ? '' : 's'}</p>
            <ul className="divide-y divide-line">
              {leftovers.map((id) => {
                const val = spots[id] ?? 'out';
                const options: { v: LeftoverSpot; l: string; aria: string; team?: TeamKey }[] = [
                  { v: 'a', l: 'A', aria: aTeamName(auction, 'a'), team: 'a' },
                  { v: 'b', l: 'B', aria: aTeamName(auction, 'b'), team: 'b' },
                  { v: 'both', l: 'Both', aria: 'Both teams (common player)' },
                  { v: 'out', l: 'Out', aria: 'Not playing' },
                ];
                return (
                  <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={30} />
                      <span className="truncate font-semibold">{nameOf(id)}</span>
                    </span>
                    <div role="radiogroup" aria-label={`Assign ${nameOf(id)}`} className="flex rounded-full border border-line bg-surface p-0.5">
                      {options.map((opt) => (
                        <button
                          key={opt.v}
                          type="button"
                          role="radio"
                          aria-checked={val === opt.v}
                          aria-label={opt.aria}
                          onClick={() => setSpots((prev) => ({ ...prev, [id]: opt.v }))}
                          className={cn(
                            'inline-flex h-8 min-w-10 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold transition',
                            val === opt.v ? 'bg-chip text-chip-ink shadow-sm' : 'text-muted hover:text-ink',
                          )}
                        >
                          {opt.team && <span aria-hidden className="size-2 rounded-full" style={{ background: aTeamFill(auction, opt.team) }} />}
                          {opt.l}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {TEAM_KEYS.map((k) => (
            <div key={k} className="overflow-hidden rounded-2xl border border-line">
              <div className="flex items-center justify-between px-3.5 py-2 text-sm font-bold text-white" style={{ background: aTeamFill(auction, k) }}>
                <span className="truncate">{aTeamName(auction, k)}</span>
                <span className="text-xs opacity-90">{preview[k].players.length} players</span>
              </div>
              <ul className="divide-y divide-line text-sm">
                {preview[k].players.map((id) => {
                  const isCap = id === auction.teams[k].captainId;
                  const onBoth = preview.a.players.includes(id) && preview.b.players.includes(id);
                  return (
                    <li key={id} className="flex items-center gap-2.5 px-3.5 py-2">
                      <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={26} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(id)}</span>
                      {isCap && <Badge tone="volt">Captain</Badge>}
                      {onBoth && <Badge tone="info">Both</Badge>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        {isAdmin ? (
          <div className="flex flex-wrap gap-2">
            {onBackToUnsold && (
              <Button variant="secondary" onClick={onBackToUnsold}>
                Back to re-auction
              </Button>
            )}
            <Button size="lg" className="flex-1" disabled={saving || auction.status === 'paused'} onClick={finish}>
              <Check size={18} /> {saving ? 'Saving teams…' : 'Save teams to tournament'}
            </Button>
          </div>
        ) : (
          <Notice tone="info">Waiting for an admin to review and save the final teams to the tournament.</Notice>
        )}
      </div>
    </Card>
  );
}

/** Live auction stage, captain bidding controls, admin auctioneer tools, and rosters/pool views. */
export function AuctionRoom({ tournament, auction }: { tournament: Tournament; auction: Auction }) {
  // Never auto-reload the PWA while a live auction is open.
  useHoldUpdates(true);

  const { nameOf, playersById, ratings } = useData();
  const { isAdmin, playerId: myPlayerId, user, signIn } = useAuth();
  const { archived, href, fullUrl } = useGroup();
  const navigate = useNavigate();

  const myCaptainTeam: TeamKey | null =
    archived
      ? null
      : myPlayerId && myPlayerId === auction.teams.a.captainId
        ? 'a'
        : myPlayerId && myPlayerId === auction.teams.b.captainId
          ? 'b'
          : null;

  const lot = auction.currentLot;
  const sealed = useSealedLotBids(auction, myCaptainTeam);

  const [tab, setTab] = useState<BottomTab>('rosters');
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'undoSale' | 'redo' | 'cancel' | null>(null);
  const [forceFinalize, setForceFinalize] = useState(false);

  const strengthOf = (id: PlayerId) => establishedLevel(ratings.get(id)) ?? playersById.get(id)?.level ?? 3;
  const ratingLabel = (id: PlayerId) => {
    const r = establishedLevel(ratings.get(id));
    return r !== null ? `Rating ${oneDecimal(r)}` : levelName(playersById.get(id)?.level ?? 3);
  };

  const runAction = async (label: string, fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(label);
    try {
      await fn();
      if (okMsg) toast(okMsg, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const shareAuction = () =>
    shareLink({
      title: `${tournament.name} · Player Auction`,
      text: `Watch the live player auction for ${tournament.name}`,
      url: fullUrl(`/tournaments/${tournament.id}/auction`),
    });

  const isPaused = auction.status === 'paused';
  const priceByPlayer = useMemo(() => new Map(auction.sales.map((s) => [s.playerId, s.amount])), [auction.sales]);
  const lastSale = auction.sales[auction.sales.length - 1] ?? null;
  const allFull = bothTeamsFull(auction);
  const leftovers = useMemo(() => leftoverPlayers(auction), [auction]);

  // For spectators & captains in 'random' order, show remaining queue alphabetically so the shuffle order isn't spoiled.
  const displayedQueue = useMemo(() => {
    if (auction.order === 'random') return [...auction.queue].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    return auction.queue;
  }, [auction.queue, auction.order, nameOf]);

  const sealedResolution = useMemo(() => {
    if (!lot || auction.mode !== 'sealed' || lot.phase !== 'revealed' || !sealed.bothLoaded) return null;
    return resolveSealedBids(sealed.bids.a?.amount ?? null, sealed.bids.b?.amount ?? null, lot.tiedAt);
  }, [lot, auction.mode, sealed.bothLoaded, sealed.bids.a, sealed.bids.b]);

  const lotTag = lot
    ? lot.subRound > 1
      ? `Tie-breaker #${lot.subRound}`
      : auction.round > 1
        ? `Re-auction · Rd ${auction.round}`
        : `Lot #${auction.lotSeq}`
    : undefined;

  const canAutoAdvanceNext = !allFull && auction.order !== 'manual' && auction.queue.length > 0;
  const nextAutoPlayer = canAutoAdvanceNext ? auction.queue[0] : null;
  const lotKey = lot ? `${lot.id}:${lot.subRound}:${lot.phase}` : 'none';

  // forceFinalize only applies when the queue is empty (so Undo last sale exits finalize automatically).
  const showFinalize = !lot && (allFull || (auction.queue.length === 0 && (forceFinalize || auction.unsold.length === 0)));

  const hasUnsettledActivity = Boolean(
    lot &&
      ((auction.mode === 'open' && lot.bids.length > 0) ||
        (auction.mode === 'sealed' && (lot.sealedSubmitted.a || lot.sealedSubmitted.b))),
  );

  const requestRedoLot = () => {
    if (hasUnsettledActivity) {
      setDialog('redo');
    } else {
      runAction('redo', () => adminRedoCurrentLot(auction.id));
    }
  };

  // In Open mode, only show "next bid wins immediately" if the remaining non-passed captain can actually afford to bid.
  const openOneSidePassed = lot && auction.mode === 'open' && lot.phase === 'bidding' && (lot.passed.a !== lot.passed.b);
  const openPassedSide: TeamKey | null = openOneSidePassed ? (lot.passed.a ? 'a' : 'b') : null;
  const openActiveSide: TeamKey | null = openPassedSide ? otherTeam(openPassedSide) : null;
  const openActiveCanBid = openActiveSide ? maxBidFor(auction, openActiveSide) >= minNextBid(auction) : false;

  // In Sealed mode tie, check whether at least one captain can legally afford a tie-breaker raise.
  const tieNextMin = sealedResolution?.outcome === 'tie' ? sealedResolution.amount + auction.minIncrement : 0;
  const canRaiseTie =
    sealedResolution?.outcome === 'tie' &&
    (maxBidFor(auction, 'a') >= tieNextMin || maxBidFor(auction, 'b') >= tieNextMin);

  const activeLotInterruptedByUndo = Boolean(lot && (lot.phase === 'bidding' || lot.phase === 'revealed'));

  return (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isPaused ? (
            <Badge tone="warn">
              <Pause size={12} /> Paused
            </Badge>
          ) : (
            <Badge tone="live">
              <LiveDot /> Live auction
            </Badge>
          )}
          <Badge tone="info">{auction.mode === 'open' ? 'Open ascending' : 'Sealed bid'}</Badge>
          {myCaptainTeam && (
            <Badge tone="volt" className="max-w-44">
              <span className="truncate">Captain · {aTeamName(auction, myCaptainTeam)}</span>
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={shareAuction}>
            <Share2 size={15} /> Share
          </Button>
          {isAdmin && (
            <Menu
              label="Auction controls"
              trigger={<MoreVertical size={20} />}
              items={[
                {
                  label: isPaused ? 'Resume auction' : 'Pause auction',
                  icon: isPaused ? <Play size={16} /> : <Pause size={16} />,
                  disabled: busy !== null,
                  onClick: () => runAction('status', () => adminSetAuctionStatus(auction.id, isPaused ? 'live' : 'paused')),
                },
                ...(lastSale
                  ? [
                      {
                        label: `Undo last sale (${nameOf(lastSale.playerId)})`,
                        icon: <RotateCcw size={16} />,
                        disabled: busy !== null,
                        onClick: () => setDialog('undoSale'),
                      },
                    ]
                  : []),
                {
                  label: 'Cancel auction',
                  icon: <Trash2 size={16} />,
                  danger: true,
                  disabled: busy !== null,
                  onClick: () => setDialog('cancel'),
                },
              ]}
            />
          )}
        </div>
      </div>

      {/* Sign-in prompt for unlinked visitors in case they are a captain */}
      {!myCaptainTeam && !isAdmin && !user && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm">
          <span className="text-muted">Watching live. Are you one of the captains?</span>
          <Button size="sm" variant="secondary" onClick={() => signIn()}>
            Sign in to bid
          </Button>
        </div>
      )}

      {/* Team purses & remaining spots */}
      <PurseScoreboard auction={auction} myCaptainTeam={myCaptainTeam} />

      {isPaused && (
        <Notice tone="warn" className="flex flex-wrap items-center justify-between gap-2">
          <span>Auction is paused — bidding and admin lot actions are on hold.</span>
          {isAdmin && (
            <Button size="sm" variant="primary" disabled={busy !== null} onClick={() => runAction('resume', () => adminSetAuctionStatus(auction.id, 'live'))}>
              <Play size={14} /> Resume
            </Button>
          )}
        </Notice>
      )}

      {/* ================================================= ACTIVE LOT STAGE */}
      <div aria-live="polite">
        {lot && (
          <Card className="animate-rise overflow-hidden">
            <div className="space-y-4 p-4">
              <ScoutingCard playerId={lot.playerId} basePrice={lot.basePrice} tag={lotTag} />

              {/* -------------------- OPEN ASCENDING · BIDDING -------------------- */}
              {auction.mode === 'open' && lot.phase === 'bidding' && (
                <div className="space-y-4 border-t border-line pt-4">
                  {lot.highestBidder && lot.currentBid !== null ? (
                    <div
                      className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white"
                      style={{ background: aTeamFill(auction, lot.highestBidder) }}
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold tracking-[0.14em] uppercase opacity-85">Current highest bid</p>
                        <p className="truncate text-lg font-extrabold">{aTeamName(auction, lot.highestBidder)}</p>
                      </div>
                      <span
                        className="font-score tabular text-[3rem] leading-none font-black"
                        aria-label={`Current bid ${lot.currentBid} by ${aTeamName(auction, lot.highestBidder)}`}
                      >
                        {lot.currentBid}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-surface-2/60 px-4 py-3">
                      <div>
                        <p className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">Opening bid</p>
                        <p className="text-sm font-semibold text-muted">Waiting for first bid…</p>
                      </div>
                      <span className="font-score tabular text-[2.6rem] leading-none font-black text-ink" aria-label={`Opening bid ${lot.basePrice}`}>
                        {lot.basePrice}
                      </span>
                    </div>
                  )}

                  {openPassedSide && (
                    <Notice tone="info">
                      {aTeamName(auction, openPassedSide)} {isTeamFull(auction, openPassedSide) ? 'has a full squad' : 'passed'}
                      {openActiveCanBid ? ' — next bid wins immediately!' : '.'}
                    </Notice>
                  )}

                  {myCaptainTeam && (
                    <OpenCaptainControls
                      key={lotKey}
                      auction={auction}
                      lot={lot}
                      team={myCaptainTeam}
                      busy={busy}
                      onBid={(amt) => runAction('bid', () => placeOpenBid(auction.id, myCaptainTeam, amt))}
                      onPass={() => runAction('pass', () => passOpenLot(auction.id, myCaptainTeam))}
                    />
                  )}

                  {lot.bids.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <span className="font-semibold">Bids:</span>
                      {[...lot.bids]
                        .reverse()
                        .slice(0, 6)
                        .map((b, i) => (
                          <span key={`${b.at}-${i}`} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 font-semibold text-ink">
                            <span className="size-2 rounded-full" style={{ background: aTeamFill(auction, b.team) }} />
                            {aTeamName(auction, b.team)} · {b.amount}
                          </span>
                        ))}
                    </div>
                  )}

                  {isAdmin && (
                    <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                      {lot.highestBidder && lot.currentBid !== null ? (
                        <Button
                          className="flex-1"
                          variant="accent"
                          disabled={busy !== null || isPaused}
                          onClick={() => runAction('sell', () => adminSellLot(auction.id))}
                        >
                          <Gavel size={16} /> Sold to {aTeamName(auction, lot.highestBidder)} ({lot.currentBid})
                        </Button>
                      ) : (
                        <Button
                          className="flex-1"
                          variant="secondary"
                          disabled={busy !== null || isPaused}
                          onClick={() => runAction('unsold', () => adminUnsoldLot(auction.id))}
                        >
                          <SkipForward size={16} /> Mark Unsold
                        </Button>
                      )}
                      {lot.bids.length > 0 && (
                        <Button variant="secondary" disabled={busy !== null} onClick={() => runAction('undoBid', () => adminUndoLastBid(auction.id))}>
                          <Undo2 size={16} /> Undo bid
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* -------------------- SEALED BID · BIDDING -------------------- */}
              {auction.mode === 'sealed' && lot.phase === 'bidding' && (
                <div className="space-y-4 border-t border-line pt-4">
                  {lot.tiedAt !== null && (
                    <Notice tone="warn">
                      Tie-breaker Round {lot.subRound}: both captains tied at <strong>{lot.tiedAt}</strong>. Lock in a new secret bid of at least{' '}
                      <strong>{lot.minBid}</strong>, or Pass.
                    </Notice>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    {TEAM_KEYS.map((k) => {
                      const done = lot.sealedSubmitted[k];
                      const full = isTeamFull(auction, k);
                      return (
                        <div
                          key={k}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-sm',
                            done ? 'border-good/30 bg-good-bg/60' : 'border-line bg-surface-2/60',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="size-2.5 shrink-0 rounded-full" style={{ background: aTeamFill(auction, k) }} />
                            <span className="truncate font-semibold">{aTeamName(auction, k)}</span>
                          </span>
                          <span className={cn('shrink-0 text-xs font-semibold', done ? 'text-good' : 'text-muted')}>
                            {full ? 'Full' : done ? 'Locked in ✓' : 'Deciding…'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {myCaptainTeam && (
                    <SealedCaptainControls
                      key={lotKey}
                      auction={auction}
                      lot={lot}
                      team={myCaptainTeam}
                      busy={busy}
                      myBid={sealed.bids[myCaptainTeam]}
                      myBidLoaded={sealed.loaded[myCaptainTeam]}
                      onSubmit={(amt) => runAction('sealed', () => submitSealedBid(auction.id, myCaptainTeam, amt), 'Secret bid locked in')}
                      onPass={() => runAction('sealedPass', () => submitSealedBid(auction.id, myCaptainTeam, null), 'Pass locked in')}
                    />
                  )}

                  {!myCaptainTeam && (
                    <p className="text-center text-xs text-muted">Bids stay strictly secret until both captains lock in, then reveal automatically.</p>
                  )}

                  {isAdmin && (
                    <div className="flex justify-end border-t border-line pt-3">
                      <Button size="sm" variant="ghost" disabled={busy !== null || isPaused} onClick={requestRedoLot}>
                        <RefreshCw size={14} /> Restart lot
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* -------------------- SEALED BID · AUTO-REVEALED -------------------- */}
              {auction.mode === 'sealed' && lot.phase === 'revealed' && (
                <div className="space-y-4 border-t border-line pt-4">
                  <div className="grid grid-cols-2 gap-3">
                    {TEAM_KEYS.map((k) => {
                      const amt = sealed.bids[k]?.amount ?? null;
                      const isWinner = sealedResolution?.outcome === 'sold' && sealedResolution.winner === k;
                      return (
                        <div
                          key={k}
                          className={cn(
                            'flex flex-col items-center justify-center rounded-2xl border-2 p-4 text-center transition',
                            isWinner ? 'text-white shadow-md' : 'border-line bg-surface-2/60',
                          )}
                          style={isWinner ? { background: aTeamFill(auction, k), borderColor: aTeamFill(auction, k) } : undefined}
                        >
                          <span className={cn('text-xs font-bold tracking-wide uppercase', isWinner ? 'opacity-90' : 'text-muted')}>
                            {aTeamName(auction, k)}
                          </span>
                          <span
                            className="font-score tabular mt-1 text-[2.8rem] leading-none font-black"
                            aria-label={`${aTeamName(auction, k)} bid ${sealed.loaded[k] ? (amt !== null ? amt : 'passed') : 'loading'}`}
                          >
                            {sealed.loaded[k] ? (amt !== null ? amt : 'PASS') : '…'}
                          </span>
                          {isWinner && (
                            <span className="mt-1.5 rounded-full bg-volt px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-volt-ink uppercase">Winner</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!sealed.bothLoaded && (
                    sealed.error ? (
                      <Notice tone="bad" className="flex flex-wrap items-center justify-between gap-2">
                        <span>Couldn&apos;t load revealed bids: {sealed.error}</span>
                        <Button size="sm" variant="secondary" onClick={sealed.retry}>
                          <RefreshCw size={14} /> Retry
                        </Button>
                      </Notice>
                    ) : (
                      <div className="py-2">
                        <Spinner label="Revealing bids…" />
                      </div>
                    )
                  )}

                  {sealedResolution && (
                    <>
                      {sealedResolution.outcome === 'sold' && (
                        <Notice tone="good" className="text-center font-semibold">
                          {aTeamName(auction, sealedResolution.winner)} wins {nameOf(lot.playerId)} for {sealedResolution.amount}!
                        </Notice>
                      )}
                      {sealedResolution.outcome === 'unsold' && (
                        <Notice tone="info" className="text-center font-semibold">
                          Both captains passed — {nameOf(lot.playerId)} goes Unsold.
                        </Notice>
                      )}
                      {sealedResolution.outcome === 'tie' && (
                        <Notice tone="warn" className="text-center font-semibold">
                          {canRaiseTie
                            ? `Tied at ${sealedResolution.amount}! Start an instant tie-breaker re-bid (min ${tieNextMin}) or flip a coin.`
                            : `Tied at ${sealedResolution.amount}, and neither captain has remaining budget to bid ${tieNextMin}. Flip a coin to settle!`}
                        </Notice>
                      )}
                      {sealedResolution.outcome === 'tie_deadlock' && (
                        <Notice tone="warn" className="text-center font-semibold">
                          Both captains passed the tie-breaker (tied at {sealedResolution.amount}). Flip a coin or choose a winner.
                        </Notice>
                      )}

                      {isAdmin && (
                        <div className="space-y-2 border-t border-line pt-3">
                          {sealedResolution.outcome === 'sold' && (() => {
                            const fillsBoth =
                              auction.teams[sealedResolution.winner].picks.length + 1 >= auction.targetPicks &&
                              isTeamFull(auction, otherTeam(sealedResolution.winner));
                            const autoNext = fillsBoth ? null : nextAutoPlayer;
                            return (
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  className="flex-1"
                                  variant="primary"
                                  disabled={busy !== null || isPaused}
                                  onClick={() =>
                                    runAction('settle', () =>
                                      adminSettleSealedLot(auction.id, { kind: 'sold', team: sealedResolution.winner, amount: sealedResolution.amount, settledBy: 'bid' }),
                                    )
                                  }
                                >
                                  <Check size={16} /> Confirm sale
                                </Button>
                                {autoNext && (
                                  <Button
                                    variant="secondary"
                                    disabled={busy !== null || isPaused}
                                    onClick={() =>
                                      runAction('settleNext', () =>
                                        adminSettleSealedLot(
                                          auction.id,
                                          { kind: 'sold', team: sealedResolution.winner, amount: sealedResolution.amount, settledBy: 'bid' },
                                          autoNext,
                                        ),
                                      )
                                    }
                                  >
                                    Confirm &amp; Next
                                  </Button>
                                )}
                                <Button variant="ghost" disabled={busy !== null || isPaused} onClick={requestRedoLot}>
                                  <RefreshCw size={15} /> Redo
                                </Button>
                              </div>
                            );
                          })()}

                          {sealedResolution.outcome === 'unsold' && (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                className="flex-1"
                                variant="secondary"
                                disabled={busy !== null || isPaused}
                                onClick={() => runAction('settleUnsold', () => adminSettleSealedLot(auction.id, { kind: 'unsold' }, nextAutoPlayer))}
                              >
                                <SkipForward size={16} /> {nextAutoPlayer ? 'Confirm Unsold & Next' : 'Confirm Unsold'}
                              </Button>
                              <Button variant="ghost" disabled={busy !== null || isPaused} onClick={requestRedoLot}>
                                <RefreshCw size={15} /> Redo
                              </Button>
                            </div>
                          )}

                          {sealedResolution.outcome === 'tie' && (
                            <div className="flex flex-wrap gap-2">
                              {canRaiseTie && (
                                <Button
                                  className="flex-1"
                                  variant="accent"
                                  disabled={busy !== null || isPaused}
                                  onClick={() => runAction('tiebreak', () => adminStartTieBreaker(auction.id, sealedResolution.amount))}
                                >
                                  <Gavel size={16} /> Start tie-breaker (min {tieNextMin})
                                </Button>
                              )}
                              <Button
                                className={canRaiseTie ? undefined : 'flex-1'}
                                variant={canRaiseTie ? 'secondary' : 'accent'}
                                disabled={busy !== null || isPaused}
                                onClick={() => {
                                  const lucky: TeamKey = Math.random() < 0.5 ? 'a' : 'b';
                                  runAction(
                                    'coin',
                                    () =>
                                      adminSettleSealedLot(auction.id, {
                                        kind: 'sold',
                                        team: lucky,
                                        amount: sealedResolution.amount,
                                        settledBy: 'coin',
                                      }),
                                    `Coin flip awarded to ${aTeamName(auction, lucky)}`,
                                  );
                                }}
                              >
                                <Dices size={16} /> Flip coin ({sealedResolution.amount})
                              </Button>
                            </div>
                          )}

                          {sealedResolution.outcome === 'tie_deadlock' && (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                className="flex-1"
                                variant="accent"
                                disabled={busy !== null || isPaused}
                                onClick={() => {
                                  const lucky: TeamKey = Math.random() < 0.5 ? 'a' : 'b';
                                  runAction(
                                    'coin',
                                    () =>
                                      adminSettleSealedLot(auction.id, {
                                        kind: 'sold',
                                        team: lucky,
                                        amount: sealedResolution.amount,
                                        settledBy: 'coin',
                                      }),
                                    `Coin flip awarded to ${aTeamName(auction, lucky)}`,
                                  );
                                }}
                              >
                                <Dices size={16} /> Flip coin ({sealedResolution.amount})
                              </Button>
                              {TEAM_KEYS.map((k) => (
                                <Button
                                  key={k}
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy !== null || isPaused || isTeamFull(auction, k) || auction.teams[k].purse < sealedResolution.amount}
                                  onClick={() =>
                                    runAction('award', () =>
                                      adminSettleSealedLot(auction.id, {
                                        kind: 'sold',
                                        team: k,
                                        amount: sealedResolution.amount,
                                        settledBy: 'award',
                                      }),
                                    )
                                  }
                                >
                                  Award {aTeamName(auction, k)}
                                </Button>
                              ))}
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy !== null || isPaused}
                                onClick={() => runAction('unsold', () => adminSettleSealedLot(auction.id, { kind: 'unsold' }))}
                              >
                                Mark Unsold
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* -------------------- SOLD / UNSOLD BANNER -------------------- */}
              {(lot.phase === 'sold' || lot.phase === 'unsold') && (
                <div className="space-y-3 border-t border-line pt-4">
                  {lot.phase === 'sold' && lot.winner && lot.finalAmount !== null ? (
                    <div
                      className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-white"
                      style={{ background: aTeamFill(auction, lot.winner) }}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-volt px-2.5 py-0.5 text-[10px] font-bold tracking-widest text-volt-ink uppercase">Sold</span>
                          {lot.settledBy === 'coin' && (
                            <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase">Coin flip</span>
                          )}
                          {lot.settledBy === 'award' && (
                            <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase">Admin award</span>
                          )}
                        </div>
                        <p className="mt-1 text-lg font-extrabold">{aTeamName(auction, lot.winner)}</p>
                      </div>
                      <span
                        className="font-score tabular text-[3rem] leading-none font-black"
                        aria-label={`Sold to ${aTeamName(auction, lot.winner)} for ${lot.finalAmount}`}
                      >
                        {lot.finalAmount}
                      </span>
                    </div>
                  ) : (
                    <Notice tone="info" className="text-center font-semibold">
                      Unsold — {nameOf(lot.playerId)} can return in a re-auction pass.
                    </Notice>
                  )}

                  {isAdmin && (
                    <div className="flex flex-wrap gap-2">
                      {allFull ? (
                        <Button block size="lg" disabled={busy !== null || isPaused} onClick={() => runAction('dismiss', () => adminDismissLotBanner(auction.id))}>
                          <Check size={18} /> Review &amp; finalize teams
                        </Button>
                      ) : canAutoAdvanceNext && nextAutoPlayer ? (
                        <Button block size="lg" disabled={busy !== null || isPaused} onClick={() => runAction('next', () => openAuctionLot(auction.id, nextAutoPlayer))}>
                          <Play size={18} /> Next player
                        </Button>
                      ) : auction.queue.length > 0 ? (
                        <Button block size="lg" disabled={busy !== null || isPaused} onClick={() => runAction('dismiss', () => adminDismissLotBanner(auction.id))}>
                          <Users size={18} /> Pick next player ({auction.queue.length} left)
                        </Button>
                      ) : auction.unsold.length > 0 ? (
                        <Button
                          block
                          size="lg"
                          disabled={busy !== null || isPaused}
                          onClick={() =>
                            runAction('reauction', async () => {
                              setForceFinalize(false);
                              await adminStartReauctionRound(auction.id, strengthOf, nameOf);
                            })
                          }
                        >
                          <RefreshCw size={18} /> Start Re-auction Round {auction.round + 1} ({auction.unsold.length} unsold)
                        </Button>
                      ) : (
                        <Button block size="lg" disabled={busy !== null || isPaused} onClick={() => runAction('dismiss', () => adminDismissLotBanner(auction.id))}>
                          <Check size={18} /> Review &amp; finalize teams
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        )}
      </div>

      {/* ================================================= BETWEEN LOTS */}
      {!lot && !showFinalize && (
        <Card className="animate-rise">
          {auction.queue.length > 0 ? (
            <>
              <CardHeader
                title={auction.round > 1 ? `Re-auction · Round ${auction.round}` : 'Ready for next player'}
                subtitle={`${auction.queue.length} player${auction.queue.length === 1 ? '' : 's'} left in this round.`}
              />
              <div className="space-y-3 p-4">
                {isAdmin ? (
                  auction.order === 'manual' ? (
                    <ul className="divide-y divide-line rounded-2xl border border-line">
                      {auction.queue.map((id) => (
                        <li key={id} className="flex items-center gap-3 px-3 py-2.5">
                          <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={32} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold leading-tight">{nameOf(id)}</p>
                            <p className="text-xs text-muted">
                              {ratingLabel(id)} · Base {basePriceOf(auction, id)}
                            </p>
                          </div>
                          <Button size="sm" disabled={busy !== null || isPaused} onClick={() => runAction('open', () => openAuctionLot(auction.id, id))}>
                            <Gavel size={14} /> Auction
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      {auction.order === 'rating' && (
                        <p className="text-sm text-muted">
                          Up next: <strong className="text-ink">{nameOf(auction.queue[0])}</strong> ({ratingLabel(auction.queue[0])} · Base{' '}
                          {basePriceOf(auction, auction.queue[0])})
                        </p>
                      )}
                      <Button size="lg" block disabled={busy !== null || isPaused} onClick={() => runAction('open', () => openAuctionLot(auction.id, auction.queue[0]))}>
                        <Gavel size={18} /> {auction.lotSeq === 0 ? 'Bring up first player' : 'Next player'}
                      </Button>
                    </>
                  )
                ) : (
                  <p className="py-3 text-center text-sm text-muted">Waiting for the admin to bring up the next player…</p>
                )}
              </div>
            </>
          ) : (
            <>
              <CardHeader
                title={`Round ${auction.round} complete`}
                subtitle={`${auction.unsold.length} unsold player${auction.unsold.length === 1 ? '' : 's'} available for re-auction.`}
              />
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap gap-1.5">
                  {auction.unsold.map((id) => (
                    <Badge key={id} tone="neutral">
                      {nameOf(id)} · Base {basePriceOf(auction, id)}
                    </Badge>
                  ))}
                </div>
                {isAdmin ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="flex-1"
                      size="lg"
                      disabled={busy !== null || isPaused}
                      onClick={() =>
                        runAction('reauction', async () => {
                          setForceFinalize(false);
                          await adminStartReauctionRound(auction.id, strengthOf, nameOf);
                        })
                      }
                    >
                      <RefreshCw size={18} /> Start Re-auction Round {auction.round + 1}
                    </Button>
                    <Button variant="secondary" disabled={isPaused} onClick={() => setForceFinalize(true)}>
                      Finish &amp; assign manually
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted">Waiting for the admin to start the re-auction round or finalize teams.</p>
                )}
              </div>
            </>
          )}
        </Card>
      )}

      {/* ================================================= FINALIZE PANEL */}
      {showFinalize && (
        <FinalizePanel
          key={leftovers.join(',')}
          auction={auction}
          tournament={tournament}
          isAdmin={isAdmin}
          onBackToUnsold={!allFull && auction.unsold.length > 0 ? () => setForceFinalize(false) : undefined}
        />
      )}

      {/* ================================================= ROSTERS / POOL / SALES */}
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'rosters', label: `Rosters (${auction.sales.length + 2 + auction.commonPlayers.length})` },
          { value: 'pool', label: `Pool (${auction.queue.length + auction.unsold.length})` },
          { value: 'sales', label: `Sales (${auction.sales.length})` },
        ]}
      />

      {tab === 'rosters' && (
        <div className="grid gap-3 sm:grid-cols-2">
          {TEAM_KEYS.map((k) => {
            const team = auction.teams[k];
            const spent = team.startPurse - team.purse;
            return (
              <Card key={k} className="overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 text-sm font-bold text-white" style={{ background: aTeamFill(auction, k) }}>
                  <span className="truncate">{aTeamName(auction, k)}</span>
                  <span className="text-xs opacity-90">
                    Spent {spent} · Left {team.purse}
                  </span>
                </div>
                <ul className="divide-y divide-line text-sm">
                  <li className="flex items-center gap-2.5 px-3.5 py-2">
                    <Avatar name={nameOf(team.captainId)} photo={playersById.get(team.captainId)?.photo} size={28} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(team.captainId)}</span>
                    <Badge tone="volt">Captain</Badge>
                  </li>
                  {team.picks.map((id) => (
                    <li key={id} className="flex items-center gap-2.5 px-3.5 py-2">
                      <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={28} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(id)}</span>
                      <span className="font-score tabular text-lg font-black text-muted">{priceByPlayer.get(id) ?? 0}</span>
                    </li>
                  ))}
                  {auction.commonPlayers.map((id) => (
                    <li key={`common-${id}`} className="flex items-center gap-2.5 px-3.5 py-2">
                      <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={28} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(id)}</span>
                      <Badge tone="info">Both</Badge>
                    </li>
                  ))}
                  {team.picks.length === 0 && (
                    <li className="px-3.5 py-3 text-xs text-muted">No auction picks yet ({auction.targetPicks} spots to fill).</li>
                  )}
                </ul>
              </Card>
            );
          })}
        </div>
      )}

      {tab === 'pool' && (
        <Card>
          <CardHeader
            title="Remaining pool"
            subtitle={auction.order === 'random' ? 'Shown alphabetically so the random order stays a surprise.' : undefined}
          />
          <div className="divide-y divide-line px-2 pt-2 pb-1 text-sm">
            {displayedQueue.map((id) => (
              <div key={id} className="flex items-center gap-3 px-2 py-2">
                <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{nameOf(id)}</p>
                  <p className="text-xs text-muted">{ratingLabel(id)}</p>
                </div>
                <Badge tone="info">Base {basePriceOf(auction, id)}</Badge>
              </div>
            ))}
            {auction.unsold.map((id) => (
              <div key={`u-${id}`} className="flex items-center gap-3 px-2 py-2 opacity-75">
                <Avatar name={nameOf(id)} photo={playersById.get(id)?.photo} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{nameOf(id)}</p>
                  <p className="text-xs text-muted">{ratingLabel(id)}</p>
                </div>
                <Badge tone="neutral">Unsold · {basePriceOf(auction, id)}</Badge>
              </div>
            ))}
            {displayedQueue.length === 0 && auction.unsold.length === 0 && (
              <p className="px-2 py-4 text-center text-sm text-muted">Everyone in the pool has been auctioned.</p>
            )}
          </div>
        </Card>
      )}

      {tab === 'sales' && (
        <Card>
          <CardHeader title="Sales log" action={<Coins size={16} className="text-muted" />} />
          <ul className="divide-y divide-line pt-2 text-sm">
            {[...auction.sales].reverse().map((s, i) => (
              <li key={`${s.playerId}-${s.at}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar name={nameOf(s.playerId)} photo={playersById.get(s.playerId)?.photo} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{nameOf(s.playerId)}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted">
                    <span className="size-2 rounded-full" style={{ background: aTeamFill(auction, s.team) }} />
                    {aTeamName(auction, s.team)}
                    {s.round > 1 && <span>· Rd {s.round}</span>}
                  </p>
                </div>
                <span className="font-score tabular text-2xl font-black">{s.amount}</span>
              </li>
            ))}
            {auction.sales.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">No players sold yet.</li>}
          </ul>
        </Card>
      )}

      {/* ================================================= ADMIN DIALOGS */}
      <Dialog
        open={dialog === 'redo'}
        onClose={() => setDialog(null)}
        title="Restart this player's bidding?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Keep current bids
            </Button>
            <Button
              variant="accent"
              disabled={busy !== null}
              onClick={() => {
                setDialog(null);
                runAction('redo', () => adminRedoCurrentLot(auction.id), 'Lot restarted');
              }}
            >
              Restart lot
            </Button>
          </div>
        }
      >
        {lot && (
          <p className="text-sm">
            Clear all bids already submitted for <strong>{nameOf(lot.playerId)}</strong> and start their bidding fresh from base price{' '}
            <strong>{lot.basePrice}</strong>?
          </p>
        )}
      </Dialog>

      <Dialog
        open={dialog === 'undoSale'}
        onClose={() => setDialog(null)}
        title="Undo last sale?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Keep it
            </Button>
            <Button
              variant="accent"
              disabled={busy !== null}
              onClick={() => {
                setDialog(null);
                runAction(
                  'undoSale',
                  async () => {
                    setForceFinalize(false);
                    await adminUndoLastSale(auction.id);
                  },
                  'Last sale undone and refunded',
                );
              }}
            >
              Undo sale
            </Button>
          </div>
        }
      >
        {lastSale && (
          <div className="space-y-2 text-sm">
            <p>
              Remove <strong>{nameOf(lastSale.playerId)}</strong> from <strong>{aTeamName(auction, lastSale.team)}</strong>, refund{' '}
              <strong>{lastSale.amount}</strong> to their purse, and put them back at the front of the queue?
            </p>
            {activeLotInterruptedByUndo && lot && (
              <Notice tone="warn">
                The active lot for <strong>{nameOf(lot.playerId)}</strong> will also be cancelled (clearing any current bids) and returned to the queue.
              </Notice>
            )}
          </div>
        )}
      </Dialog>

      <Dialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        title="Cancel this auction?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Keep going
            </Button>
            <Button
              variant="danger"
              disabled={busy !== null}
              onClick={() => {
                setDialog(null);
                runAction(
                  'cancel',
                  async () => {
                    await adminCancelAuction(auction.id);
                    navigate(href(`/tournaments/${tournament.id}?tab=teams`), { replace: true });
                  },
                  'Auction cancelled',
                );
              }}
            >
              Cancel auction
            </Button>
          </div>
        }
      >
        <p className="text-sm">
          This ends the live auction and clears all bids. Existing teams on “{tournament.name}” won&apos;t be changed.
        </p>
      </Dialog>

      <div className="flex justify-center pt-1">
        <button type="button" onClick={shareAuction} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
          <Link2 size={13} /> Share live spectator link
        </button>
      </div>
    </div>
  );
}
