import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, CircleStop, Download, FileText, Gavel, Link2, MoreVertical, Pencil, RotateCcw, Share2, Trash2 } from 'lucide-react';
import { useAuth, useData } from '../lib/data/context';
import { deleteTournament, updateTournament } from '../lib/data/mutations';
import { useAuction } from '../lib/data/useAuction';
import { liveMatch, resultLine, teamScore } from '../lib/engine/tournament';
import { longDate, matchCode } from '../lib/format';
import { shareLink, type ShareMessage } from '../lib/share';
import { toast } from '../lib/toast';
import type { Tournament } from '../lib/types';
import { exportTournamentPdf } from '../components/tournament/exportTournamentPdf';
import { ResultsTab } from '../components/tournament/ResultsTab';
import { ScheduleTab } from '../components/tournament/ScheduleTab';
import { SideNames, TeamScoreBar, TournamentStatusBadge } from '../components/tournament/TeamBits';
import { TeamsTab } from '../components/tournament/TeamsTab';
import { LiveDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, Empty, Notice, Spinner } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input } from '../components/ui/Field';
import { Menu } from '../components/ui/Menu';
import { Segmented } from '../components/ui/Segmented';

type Tab = 'schedule' | 'teams' | 'results';

function DetailsForm({ t, onDone }: { t: Tournament; onDone: () => void }) {
  const [name, setName] = useState(t.name);
  const [date, setDate] = useState(t.date);
  return (
    <div className="space-y-4">
      <Field label="Name">
        <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Date">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Button
        block
        disabled={!name.trim() || !date}
        onClick={() => {
          updateTournament(t.id, { name: name.trim(), date });
          onDone();
        }}
      >
        Save
      </Button>
    </div>
  );
}

export default function TournamentPage() {
  const { id } = useParams();
  const { tournaments, nameOf } = useData();
  const { isAdmin, playerId } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<'details' | 'finish' | 'delete' | null>(null);
  const [busy, setBusy] = useState<'share' | 'download' | null>(null);
  const t = tournaments?.find((x) => x.id === id);
  const { auction } = useAuction(id, Boolean(t && t.status !== 'completed'));

  if (tournaments === null) return <Spinner />;
  if (!t) {
    return (
      <Empty title="Tournament not found">
        It may have been deleted.{' '}
        <Link to="/sessions" className="font-semibold underline">
          Back to Play
        </Link>
      </Empty>
    );
  }

  const activeAuction = auction && (auction.status === 'live' || auction.status === 'paused') ? auction : null;
  const isAuctionCaptain = Boolean(
    activeAuction && playerId && (playerId === activeAuction.teams.a.captainId || playerId === activeAuction.teams.b.captainId),
  );

  const tabs: { value: Tab; label: string }[] = [
    { value: 'schedule', label: 'Schedule' },
    { value: 'teams', label: 'Teams' },
    { value: 'results', label: 'Results' },
  ];
  const requested = params.get('tab') as Tab | null;
  const tab = tabs.some((x) => x.value === requested) ? requested! : 'schedule';
  const live = liveMatch(t);
  const score = teamScore(t);

  // Goes with the link and with the PDF.
  const message: ShareMessage = { title: t.name, text: `${t.name}: schedule, live scores and results`, url: `${window.location.origin}/tournaments/${t.id}` };

  const exportPdf = async (mode: 'share' | 'download') => {
    setBusy(mode);
    try {
      const result = await exportTournamentPdf(t, nameOf, message, mode);
      if (result === 'downloaded') toast('PDF downloaded', 'success');
    } catch (e) {
      toast(`Couldn't create the PDF: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <Link to="/sessions" className="mb-2 inline-flex items-center gap-1 rounded-full py-1 pr-3 text-sm font-semibold text-muted hover:text-ink">
        <ChevronLeft size={16} /> Play
      </Link>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[1.9rem] leading-[1.02] font-extrabold tracking-[-0.035em]">{t.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            {longDate(t.date)} <TournamentStatusBadge t={t} />
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Menu
            label="Share"
            triggerClassName="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold hover:bg-surface-2 disabled:opacity-50"
            trigger={
              <>
                <Share2 size={16} /> {busy ? 'Preparing…' : 'Share'}
              </>
            }
            items={[
              // The link opens this page in the app: the installed app on Android, the browser on iPhone.
              { label: 'Share link', icon: <Link2 size={16} />, onClick: () => shareLink(message) },
              { label: score.played ? 'Share results PDF' : 'Share schedule PDF', icon: <FileText size={16} />, onClick: () => !busy && exportPdf('share') },
              { label: score.played ? 'Download results PDF' : 'Download schedule PDF', icon: <Download size={16} />, onClick: () => !busy && exportPdf('download') },
            ]}
          />
          {isAdmin && (
            <Menu
              trigger={<MoreVertical size={20} />}
              items={[
                { label: 'Edit name and date', icon: <Pencil size={16} />, onClick: () => setDialog('details') },
                t.status === 'completed'
                  ? {
                      label: 'Reopen tournament',
                      icon: <RotateCcw size={16} />,
                      onClick: () => updateTournament(t.id, { status: score.played ? 'live' : 'upcoming' }),
                    }
                  : { label: 'Finish tournament', icon: <CircleStop size={16} />, onClick: () => setDialog('finish') },
                { label: 'Delete tournament', icon: <Trash2 size={16} />, danger: true, onClick: () => setDialog('delete') },
              ]}
            />
          )}
        </div>
      </div>

      <TeamScoreBar t={t} className="mb-3" />

      {activeAuction && (
        <Link to={`/tournaments/${t.id}/auction`} className="mb-3 block">
          <Card className="flex items-center gap-3 border-accent/40 px-4 py-3 transition hover:-translate-y-0.5">
            <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-bold tracking-wide text-accent-ink uppercase">
              <LiveDot /> {activeAuction.status === 'paused' ? 'Paused' : 'Auction'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">
                {isAuctionCaptain ? 'You’re a team captain — tap to place bids' : 'Player auction in progress'}
              </span>
              <span className="block truncate text-xs text-muted">
                {activeAuction.currentLot
                  ? `On the block: ${nameOf(activeAuction.currentLot.playerId)}`
                  : `${activeAuction.sales.length} of ${activeAuction.targetPicks * 2} drafted · ${activeAuction.mode === 'sealed' ? 'Sealed bids' : 'Open bidding'}`}
              </span>
            </span>
            <Gavel size={18} className="shrink-0 text-primary-text" />
            <ChevronRight size={18} className="shrink-0 text-muted" />
          </Card>
        </Link>
      )}

      {live && (
        <Link to={`/tournaments/${t.id}/matches/${live.id}`} className="mb-3 block">
          <Card className="flex items-center gap-3 border-accent/40 px-4 py-3 transition hover:-translate-y-0.5">
            <span className="font-score flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-base leading-none font-black tracking-wide text-accent-ink">
              <LiveDot /> {matchCode(live.order)}
            </span>
            <span className="min-w-0 flex-1 space-y-0.5 text-sm">
              <SideNames t={t} team="a" ids={live.a} />
              <SideNames t={t} team="b" ids={live.b} />
            </span>
            <span className="font-score tabular text-[2rem] leading-none font-black">
              {live.scoreA}–{live.scoreB}
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" />
          </Card>
        </Link>
      )}

      <Segmented value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })} options={tabs} className="mb-4" />

      {tab === 'schedule' && <ScheduleTab t={t} isAdmin={isAdmin} />}
      {tab === 'teams' && <TeamsTab key={t.id} t={t} isAdmin={isAdmin} auctionActive={Boolean(activeAuction)} />}
      {tab === 'results' && <ResultsTab t={t} />}

      <Dialog open={dialog === 'details'} onClose={() => setDialog(null)} title="Tournament details">
        {dialog === 'details' && <DetailsForm t={t} onDone={() => setDialog(null)} />}
      </Dialog>
      <Dialog
        open={dialog === 'finish'}
        onClose={() => setDialog(null)}
        title="Finish the tournament?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Not yet
            </Button>
            <Button
              variant="accent"
              onClick={() => {
                updateTournament(t.id, { status: 'completed' });
                setDialog(null);
              }}
            >
              Finish
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="font-semibold">{resultLine({ ...t, status: 'completed' })}.</p>
          {live && <Notice tone="warn">{matchCode(live.order)} is still on court. Finishing now leaves it out of the result.</Notice>}
          {score.remaining > (live ? 1 : 0) && <p className="text-muted">Matches not played are left out. You can reopen the tournament later.</p>}
        </div>
      </Dialog>
      <Dialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title="Delete this tournament?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                deleteTournament(t);
                navigate('/sessions');
                toast('Tournament deleted. Admins can restore it from the Admin page for 30 days.');
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-sm">The teams, the schedule and every score in “{t.name}” are removed for everyone. Admins can restore it from Recently deleted on the Admin page for 30 days.</p>
      </Dialog>
    </div>
  );
}
