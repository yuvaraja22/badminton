import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Check, ChevronLeft, Gavel } from 'lucide-react';
import { useAuth, useData, useGroup } from '../lib/data/context';
import { useAuction } from '../lib/data/useAuction';
import { tournamentMatches } from '../lib/engine/tournament';
import { AuctionRoom } from '../components/auction/AuctionRoom';
import { AuctionSetup } from '../components/auction/AuctionSetup';
import { Button } from '../components/ui/Button';
import { Empty, Notice, Spinner } from '../components/ui/Card';

export default function TournamentAuctionPage() {
  const { id } = useParams();
  const { tournaments, ready, connectionError } = useData();
  const { isAdmin } = useAuth();
  const { href } = useGroup();
  const { auction, loading, wasCancelled, error } = useAuction(id);
  // Track which finalized run the admin chose to re-run so finishing a second auction still shows "Auction complete".
  const [restartedRunId, setRestartedRunId] = useState<string | null>(null);
  const isActive = Boolean(auction && (auction.status === 'live' || auction.status === 'paused'));

  if ((!ready && tournaments === null) || loading) return <Spinner />;
  const t = tournaments?.find((x) => x.id === id);
  if (!t) {
    return (
      <Empty title={connectionError ? "Couldn't load tournament" : 'Tournament not found'}>
        {connectionError ? <p>{connectionError}</p> : <p>It may have been deleted.</p>}{' '}
        <Link to={href('/sessions')} className="mt-2 inline-block font-semibold underline">
          Back to Play
        </Link>
      </Empty>
    );
  }

  const hasMatches = tournamentMatches(t).length > 0;
  const showSetupAfterFinalized = auction?.status === 'finalized' && restartedRunId === auction.runId;

  return (
    <div>
      <Link to={href(`/tournaments/${t.id}?tab=teams`)} className="mb-2 inline-flex items-center gap-1 rounded-full py-1 pr-3 text-sm font-semibold text-muted hover:text-ink">
        <ChevronLeft size={16} /> {t.name}
      </Link>
      <div className="mb-4">
        <h1 className="text-[1.9rem] leading-[1.02] font-extrabold tracking-[-0.035em]">Player auction</h1>
        <p className="mt-1.5 text-sm text-muted">{t.name}</p>
      </div>

      {error && <Notice tone="bad" className="mb-4">Couldn&apos;t load the auction: {error}</Notice>}
      {wasCancelled && !auction && (
        <Notice tone="info" className="mb-4">
          The live auction was cancelled by an admin. Existing teams were not changed.
        </Notice>
      )}

      {t.status === 'completed' ? (
        <Empty icon={<Gavel size={28} />} title="Tournament is finished">
          <p>Reopen this tournament if you want to run a player auction.</p>
          <Link to={href(`/tournaments/${t.id}`)} className="mt-3 inline-block font-semibold underline">
            Back to tournament
          </Link>
        </Empty>
      ) : isActive && auction ? (
        <AuctionRoom tournament={t} auction={auction} />
      ) : auction?.status === 'finalized' && !showSetupAfterFinalized ? (
        <Empty icon={<Check size={28} />} title="Auction complete">
          <p>The drafted teams have been saved to {t.name}.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link to={href(`/tournaments/${t.id}?tab=teams`)}>
              <Button>View teams</Button>
            </Link>
            {isAdmin && !hasMatches && (
              <Button variant="secondary" onClick={() => setRestartedRunId(auction.runId)}>
                <Gavel size={16} /> Run another auction
              </Button>
            )}
          </div>
        </Empty>
      ) : isAdmin ? (
        hasMatches ? (
          <Empty icon={<Gavel size={28} />} title="Matches are already scheduled">
            <p>Player auctions are run before matches are added so teams can be drafted cleanly. Edit teams directly on the Teams tab instead.</p>
            <Link to={href(`/tournaments/${t.id}?tab=teams`)} className="mt-3 inline-block font-semibold underline">
              Go to Teams tab
            </Link>
          </Empty>
        ) : (
          <AuctionSetup t={t} />
        )
      ) : (
        <Empty icon={<Gavel size={28} />} title="No live auction right now">
          <p>When an admin starts a player auction for {t.name}, you&apos;ll be able to follow every bid live right here.</p>
          <Link to={href(`/tournaments/${t.id}`)} className="mt-3 inline-block font-semibold underline">
            Back to tournament
          </Link>
        </Empty>
      )}
    </div>
  );
}
