import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, Clock, Hash, LayoutGrid, MoreVertical, Pencil, Play, Plus, RotateCcw, Trash2, Tv, WandSparkles } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useData, useGroup } from '../../lib/data/context';
import {
  addTournamentMatch,
  deleteTournamentMatch,
  editTournamentMatch,
  fillTournamentTimes,
  moveTournamentMatch,
  resetTournamentMatch,
  setTournamentMatchScore,
  setTournamentMatchTime,
  startTournamentMatch,
  type TimeShiftScope,
} from '../../lib/data/mutations';
import { useScorer } from '../../lib/data/useScorer';
import {
  backToBackDetails,
  checkMatch,
  checkStartMatch,
  courtLabel,
  courtNumbers,
  fillScheduleTimes,
  freeCourts,
  isMultiCourt,
  liveMatchOnCourt,
  livePlayerConflicts,
  matchPath,
  matchWinner,
  maxPointsFor,
  minutesBetween,
  nextSlot,
  playerRecords,
  playerTeam,
  rallyGameOf,
  rulesFor,
  scheduledOverlaps,
  scheduleWaves,
  sideSize,
  startConflictMessage,
  tournamentMatches,
  validFinalScore,
} from '../../lib/engine/tournament';
import { matchFlow } from '../../lib/engine/rally';
import { formatTime, listJoin, matchCode } from '../../lib/format';
import { teamFill, teamName, tournamentSides } from '../../lib/teamColors';
import { toast } from '../../lib/toast';
import type { MatchKind, PlayerId, TeamKey, Tournament, TournamentMatch } from '../../lib/types';
import { Badge, LiveDot } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader, Notice } from '../ui/Card';
import { Dialog } from '../ui/Dialog';
import { Field, Input, Select, Toggle } from '../ui/Field';
import { Menu, type MenuItem } from '../ui/Menu';
import { Segmented } from '../ui/Segmented';
import { EditHistory } from '../EditHistory';
import { CreateMatchesForm } from './CreateMatches';
import { TargetPicker } from './TargetPicker';
import { ScoreFlow } from './ScoreFlow';
import { StartMatchDialog } from './StartMatchDialog';
import { CourtPill, SideNames, TeamDot } from './TeamBits';

const nextOrder = (t: Tournament) => Math.max(0, ...Object.values(t.matches).map((m) => m.order)) + 1;

/** Add or edit a match: doubles or singles, each side picked from its own team (the common player is on both). */
function MatchForm({ t, match, defaultCourt, onDone }: { t: Tournament; match: TournamentMatch | null; defaultCourt?: number; onDone: () => void }) {
  const { nameOf } = useData();
  const initialSlot = match ? { court: match.court, time: match.time } : nextSlot(t);
  const [kind, setKind] = useState<MatchKind>(match?.kind ?? 'doubles');
  const [a, setA] = useState<PlayerId[]>(match?.a ?? []);
  const [b, setB] = useState<PlayerId[]>(match?.b ?? []);
  const [court, setCourt] = useState<number>(match ? match.court : (defaultCourt ?? initialSlot.court));
  const [time, setTime] = useState(initialSlot.time ?? '');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const n = sideSize(kind);
  const order = match?.order ?? nextOrder(t);
  const multi = isMultiCourt(t);
  const showCourt = multi || (match !== null && match.court > 1);
  const activeCourts = courtNumbers(t);
  // Keep a historical court selectable when editing a completed match after court count was reduced.
  const courtChoices = activeCourts.includes(court) ? activeCourts : [...activeCourts, court];

  const pick = (team: TeamKey, id: PlayerId) => {
    const [current, set] = team === 'a' ? [a, setA] : [b, setB];
    setError(null);
    setAdded(null);
    if (current.includes(id)) set(current.filter((x) => x !== id));
    else set(current.length < n ? [...current, id] : [...current.slice(1), id]);
  };

  const changeKind = (k: MatchKind) => {
    setKind(k);
    setA((x) => x.slice(0, sideSize(k)));
    setB((x) => x.slice(0, sideSize(k)));
  };

  const complete = a.length === n && b.length === n;
  const players = [...a, ...b];
  const overlaps = complete ? scheduledOverlaps(t, { id: match?.id, order, court, time: time || null, players }) : [];
  const overlapPlayers = new Set(overlaps.flatMap((o) => o.players));
  const b2b = complete ? backToBackDetails(t, order, players, { id: match?.id, court, time: time || null }) : { players: [], matches: [] };
  const repeat = b2b.players.filter((id) => !overlapPlayers.has(id));

  const save = () => {
    const problem = checkMatch(t, kind, a, b, nameOf);
    if (problem) return setError(problem);
    if (match?.status === 'live') {
      const blocker = liveMatchOnCourt(t, court);
      if (blocker && blocker.id !== match.id) {
        return setError(`${courtLabel(t, court)} is already playing ${matchCode(blocker.order)}.`);
      }
      const busy = livePlayerConflicts(t, [...a, ...b], match.id);
      if (busy.length > 0) {
        return setError(startConflictMessage(t, { ok: false, reason: 'players_busy', conflicts: busy }, nameOf));
      }
    }
    const at = time || null;
    if (match) {
      editTournamentMatch(t, match.id, { kind, a, b, time: at, ...(showCourt || court !== match.court ? { court } : {}) });
      return onDone();
    }
    addTournamentMatch(t, { kind, a, b, time: at, court: multi ? court : 1 });
    setAdded(`${matchCode(order)}${multi ? ` (${courtLabel(t, court)})` : ''} added. Pick the next one, or tap Done.`);
    setA([]);
    setB([]);
    // Project the next open slot including the match just added so rapid entry stays wave-accurate.
    const virtual: TournamentMatch = {
      id: `__new_${order}`,
      order,
      court: multi ? court : 1,
      kind,
      a,
      b,
      time: at,
      status: 'scheduled',
      scoreA: 0,
      scoreB: 0,
      log: '',
      typedPoints: 0,
      scorer: null,
      pointsToWin: null,
      maxPoints: null,
      firstServe: null,
      startedAt: null,
      completedAt: null,
    };
    const next = nextSlot({ ...t, matches: { ...t.matches, [virtual.id]: virtual } });
    if (multi) setCourt(defaultCourt ?? next.court);
    if (at && next.time) setTime(next.time);
  };

  const side = (team: TeamKey, chosen: PlayerId[], other: PlayerId[]) => (
    <div>
      <div className="mb-1.5 flex items-center gap-2 text-sm font-medium">
        <TeamDot t={t} team={team} /> {teamName(t, team)}
        <span className="text-muted">· pick {n === 2 ? 'two' : 'one'}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {t.teams[team].players.map((id) => {
          const on = chosen.includes(id);
          const taken = other.includes(id);
          return (
            <button
              key={id}
              type="button"
              disabled={taken}
              aria-pressed={on}
              onClick={() => pick(team, id)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm font-semibold transition disabled:opacity-40',
                on ? 'border-transparent text-white' : 'border-line hover:bg-surface-2',
              )}
              style={on ? { background: teamFill(t, team) } : undefined}
            >
              {nameOf(id)}
              {playerTeam(t, id) === 'both' && <span className="font-normal opacity-75"> · both</span>}
            </button>
          );
        })}
        {!t.teams[team].players.length && <span className="text-sm text-muted">No players on this team yet (Teams tab).</span>}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <Segmented
        value={kind}
        onChange={changeKind}
        options={[
          { value: 'doubles', label: 'Doubles' },
          { value: 'singles', label: 'Singles' },
        ]}
      />
      {side('a', a, b)}
      {side('b', b, a)}
      {showCourt ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Court">
            <Select value={court} onChange={(e) => setCourt(Number(e.target.value))}>
              {courtChoices.map((c) => (
                <option key={c} value={c}>
                  {courtLabel(t, c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time (tentative)">
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
      ) : (
        <Field label="Time (tentative)">
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      )}
      {overlaps.length > 0 && (
        <Notice tone="warn">
          {overlaps
            .map(
              (o) =>
                `${listJoin(o.players.map(nameOf))} also ${o.players.length === 1 ? 'plays' : 'play'} ${matchCode(o.match.order)} (${courtLabel(t, o.match.court)})${o.match.time ? ` at ${formatTime(o.match.time)}` : ' in the same round'}.`,
            )
            .join(' ')}
        </Notice>
      )}
      {repeat.length > 0 && b2b.matches.length > 0 && (
        <Notice tone="warn">
          {listJoin(repeat.map(nameOf))} also {repeat.length === 1 ? 'plays' : 'play'} {listJoin(b2b.matches.map((m) => matchCode(m.order)))}, right before this one.
        </Notice>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {added && <Notice tone="good">{added}</Notice>}
      {match ? (
        <Button block onClick={save}>
          Save
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onDone}>
            Done
          </Button>
          <Button onClick={save}>
            <Plus size={16} /> Add {matchCode(order)}
          </Button>
        </div>
      )}
    </div>
  );
}

function TimesForm({ t, onDone }: { t: Tournament; onDone: () => void }) {
  const [start, setStart] = useState(t.schedule.start ?? '07:00');
  const [minutes, setMinutes] = useState(t.schedule.minutes || 15);
  const list = tournamentMatches(t);
  const count = list.length;
  const multi = isMultiCourt(t);
  const preview = start && count > 0 ? fillScheduleTimes(start, minutes, list, t.courts) : [];
  const waves = multi && count > 0 ? scheduleWaves(list, t.courts).length : count;
  const uniqueTimes = [...new Set(preview)];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="First match at">
          <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Each match">
          <Select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[10, 12, 15, 20, 25, 30].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-sm text-muted">
        {count > 1 && start
          ? multi
            ? `Sets all ${count} times across ${t.courts} courts (${waves} round${waves === 1 ? '' : 's'}): ${formatTime(uniqueTimes[0])}${uniqueTimes.length > 1 ? ` … ${formatTime(uniqueTimes[uniqueTimes.length - 1])}` : ''}. Simultaneous matches share a start time.`
            : `Sets all ${count} times: ${formatTime(preview[0])}, ${formatTime(preview[1])} … ${formatTime(preview[preview.length - 1])}. You can still change any match afterwards.`
          : 'New matches get their times from here. You can change any of them later.'}
      </p>
      <Button
        block
        disabled={!start}
        onClick={() => {
          fillTournamentTimes(t, start, minutes);
          onDone();
        }}
      >
        {count ? 'Fill in the times' : 'Save'}
      </Button>
    </div>
  );
}

function MatchTimeForm({ t, m, onDone }: { t: Tournament; m: TournamentMatch; onDone: () => void }) {
  const [time, setTime] = useState(m.time ?? '');
  const multi = isMultiCourt(t);
  const laterAll = tournamentMatches(t).filter((x) => x.order > m.order && x.time).length;
  const laterCourt = tournamentMatches(t).filter((x) => x.order > m.order && x.court === m.court && x.time).length;
  const [shift, setShift] = useState<TimeShiftScope>(() => (multi ? (laterCourt > 0 ? 'court' : 'none') : laterAll > 0 ? 'all' : 'none'));
  const delta = m.time && time ? minutesBetween(m.time, time) : 0;
  const deltaText = delta ? ` (${delta > 0 ? '+' : '−'}${Math.abs(delta)} min)` : '';

  return (
    <div className="space-y-4">
      <Field label={`${matchCode(m.order)}${multi ? ` (${courtLabel(t, m.court)})` : ''} starts at`}>
        <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      {m.time && laterAll > 0 && !multi && (
        <Toggle
          checked={shift !== 'none'}
          onChange={(on) => setShift(on ? 'all' : 'none')}
          label={`Move the ${laterAll} later match${laterAll === 1 ? '' : 'es'} too${deltaText}`}
        />
      )}
      {m.time && laterAll > 0 && multi && (
        <div className="space-y-2">
          <span className="block text-sm font-semibold">Also shift later matches?</span>
          <Segmented
            value={shift}
            onChange={setShift}
            options={[
              ...(laterCourt > 0 ? [{ value: 'court' as const, label: courtLabel(t, m.court) }] : []),
              { value: 'all' as const, label: 'All courts' },
              { value: 'none' as const, label: 'Just this one' },
            ]}
          />
          <p className="text-xs text-muted">
            {shift === 'court'
              ? `Moves ${laterCourt} later match${laterCourt === 1 ? '' : 'es'} on ${courtLabel(t, m.court)}${deltaText}.`
              : shift === 'all'
                ? `Moves all ${laterAll} later match${laterAll === 1 ? '' : 'es'} across all courts${deltaText}.`
                : 'Leaves all other match times unchanged.'}
          </p>
        </div>
      )}
      <Button
        block
        onClick={() => {
          setTournamentMatchTime(t, m.id, time || null, laterAll > 0 ? shift : 'none');
          onDone();
        }}
      >
        Save
      </Button>
    </div>
  );
}

/** Type in a final score: a match scored on paper, or a correction. */
function ScoreForm({ t, m, onDone }: { t: Tournament; m: TournamentMatch; onDone: () => void }) {
  const [a, setA] = useState(m.status === 'scheduled' ? '' : String(m.scoreA));
  const [b, setB] = useState(m.status === 'scheduled' ? '' : String(m.scoreB));
  const [target, setTarget] = useState(rulesFor(t, m).pointsToWin);
  const [na, nb] = [Number(a), Number(b)];
  const filled = a !== '' && b !== '' && [na, nb].every((x) => Number.isInteger(x) && x >= 0 && x <= 99);
  const tied = filled && na === nb;
  const unusual = filled && !tied && !validFinalScore(na, nb, target, maxPointsFor(target));
  const box = (team: TeamKey, value: string, set: (v: string) => void) => (
    <Field
      label={
        <span className="inline-flex items-center gap-1.5">
          <TeamDot t={t} team={team} /> {teamName(t, team)}
        </span>
      }
    >
      <Input type="number" inputMode="numeric" min={0} max={99} value={value} onChange={(e) => set(e.target.value)} className="font-score tabular h-16 text-center text-4xl font-black" />
    </Field>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {box('a', a, setA)}
        {box('b', b, setB)}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium">Game to</span>
        <TargetPicker value={target} onChange={setTarget} />
      </div>
      {tied && <Notice tone="bad">A match needs a winner.</Notice>}
      {unusual && (
        <Notice tone="warn">
          That isn't a finished game to {target} (win by 2, max {maxPointsFor(target)}). It will be saved as entered.
        </Notice>
      )}
      <Button
        block
        disabled={!filled || tied}
        onClick={() => {
          setTournamentMatchScore(t, m.id, na, nb, target);
          onDone();
        }}
      >
        Save final score
      </Button>
    </div>
  );
}

function PlayerCounts({ t }: { t: Tournament }) {
  const { nameOf } = useData();
  const rank = { a: 0, both: 1, b: 2 };
  const lines = playerRecords(t).sort((x, y) => rank[x.team] - rank[y.team] || nameOf(x.playerId).localeCompare(nameOf(y.playerId)));
  if (!lines.length) return null;
  return (
    <Card>
      <CardHeader title="Matches per player" subtitle="Helps keep the schedule fair. Counts every match in the schedule." />
      <table className="tabular mt-2 w-full text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th className="px-4 py-1.5 text-left font-semibold">Player</th>
            <th className="px-2 py-1.5 font-semibold">Doubles</th>
            <th className="px-2 py-1.5 font-semibold">Singles</th>
            <th className="px-4 py-1.5 font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {lines.map((l) => (
            <tr key={l.playerId}>
              <td className="px-4 py-2">
                <span className="flex items-center gap-2">
                  {(l.team === 'a' || l.team === 'both') && <TeamDot t={t} team="a" />}
                  {(l.team === 'b' || l.team === 'both') && <TeamDot t={t} team="b" />}
                  <span className="truncate">{nameOf(l.playerId)}</span>
                  {l.team === 'both' && <span className="text-xs text-muted">both teams</span>}
                </span>
              </td>
              <td className="px-2 py-2 text-center">{l.doubles}</td>
              <td className="px-2 py-2 text-center">{l.singles}</td>
              <td className="px-4 py-2 text-center font-semibold">{l.doubles + l.singles}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

type DialogState =
  | { kind: 'add' }
  | { kind: 'create' }
  | { kind: 'times' }
  | { kind: 'edit' | 'time' | 'score' | 'delete' | 'reset'; m: TournamentMatch }
  | null;

export function ScheduleTab({ t, isAdmin, onEditCourts }: { t: Tournament; isAdmin: boolean; onEditCourts?: () => void }) {
  const navigate = useNavigate();
  const { nameOf } = useData();
  const { href } = useGroup();
  const scorer = useScorer();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [courtFilter, setCourtFilter] = useState<'all' | number>('all');
  const [startPick, setStartPick] = useState<TournamentMatch | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const list = tournamentMatches(t);
  const multi = isMultiCourt(t);
  const free = freeCourts(t);
  const canStartAny = free.length > 0;
  const doubles = list.filter((m) => m.kind === 'doubles').length;
  const noTeams = !t.teams.a.players.length || !t.teams.b.players.length;
  // A finished tournament's schedule is final: no more matches or times to set (reopen it to add some).
  const editable = isAdmin && t.status !== 'completed';
  const hrefOf = (m: TournamentMatch) => href(`/tournaments/${t.id}/matches/${m.id}`);
  const close = () => setDialog(null);

  const filterCourts = multi ? [...new Set([...courtNumbers(t), ...list.map((m) => m.court)])].sort((a, b) => a - b) : [];
  const activeFilter: 'all' | number = multi && courtFilter !== 'all' && filterCourts.includes(courtFilter) ? courtFilter : 'all';
  const visible = activeFilter === 'all' ? list : list.filter((m) => m.court === activeFilter);
  const withinCourt = activeFilter === 'all' ? undefined : activeFilter;

  const startOn = async (m: TournamentMatch, court: number) => {
    if (startingId) return;
    setStartingId(m.id);
    try {
      const ok = await startTournamentMatch(t, m.id, scorer, court, nameOf);
      if (ok) navigate(hrefOf(m));
    } finally {
      setStartingId(null);
    }
  };

  const start = (m: TournamentMatch) => {
    if (startingId) return;
    const check = checkStartMatch(t, m);
    if (!check.ok) return toast(startConflictMessage(t, check, nameOf), 'error');
    if (check.reassigned) {
      setStartPick(m);
      return;
    }
    void startOn(m, check.court);
  };

  const actions = (m: TournamentMatch, i: number): MenuItem[] => {
    const otherCourt = multi && t.courts === 2 ? (m.court === 1 ? 2 : 1) : null;
    return [
      ...(m.status === 'scheduled' && canStartAny && editable ? [{ label: 'Start and score', icon: <Play size={16} />, onClick: () => start(m) }] : []),
      ...(m.status !== 'scheduled' ? [{ label: m.status === 'live' ? 'Open the scorer' : 'Open', icon: <Tv size={16} />, onClick: () => navigate(hrefOf(m)) }] : []),
      { label: m.status === 'completed' ? 'Edit the score' : 'Enter the final score', icon: <Hash size={16} />, onClick: () => setDialog({ kind: 'score', m }) },
      { label: multi ? 'Change players & court' : 'Change players', icon: <Pencil size={16} />, onClick: () => setDialog({ kind: 'edit', m }) },
      ...(otherCourt !== null && m.status === 'scheduled' && editable
        ? [{ label: `Move to ${courtLabel(t, otherCourt)}`, icon: <ArrowLeftRight size={16} />, onClick: () => editTournamentMatch(t, m.id, { court: otherCourt }) }]
        : []),
      { label: 'Change the time', icon: <Clock size={16} />, onClick: () => setDialog({ kind: 'time', m }) },
      ...(i > 0 ? [{ label: 'Move up', icon: <ArrowUp size={16} />, onClick: () => moveTournamentMatch(t, m.id, -1, withinCourt) }] : []),
      ...(i < visible.length - 1 ? [{ label: 'Move down', icon: <ArrowDown size={16} />, onClick: () => moveTournamentMatch(t, m.id, 1, withinCourt) }] : []),
      ...(m.status !== 'scheduled' ? [{ label: 'Reset to not played', icon: <RotateCcw size={16} />, onClick: () => setDialog({ kind: 'reset', m }) }] : []),
      { label: 'Delete match', icon: <Trash2 size={16} />, danger: true, onClick: () => setDialog({ kind: 'delete', m }) },
    ];
  };

  const confirm = dialog && (dialog.kind === 'delete' || dialog.kind === 'reset') ? dialog : null;

  return (
    <div className="space-y-4">
      {editable && noTeams && <Notice tone="warn">Add players to both teams first, on the Teams tab.</Notice>}
      <Card>
        <CardHeader
          title={`${list.length} match${list.length === 1 ? '' : 'es'}`}
          subtitle={`${doubles} doubles · ${list.length - doubles} singles${multi ? ` · ${t.courts} courts` : ''}${t.schedule.start ? ` · from ${formatTime(t.schedule.start)}, ${t.schedule.minutes} min each` : ''}`}
          action={
            editable &&
            onEditCourts && (
              <Button variant="secondary" size="sm" onClick={onEditCourts}>
                <LayoutGrid size={14} /> {t.courts === 1 ? 'Courts' : `${t.courts} courts`}
              </Button>
            )
          }
        />
        {editable && (
          <div className="flex flex-wrap gap-2 px-4 pt-3">
            <Button size="sm" className="flex-1" disabled={noTeams} onClick={() => setDialog({ kind: 'create' })}>
              <WandSparkles size={15} /> Create matches
            </Button>
            <Button variant="secondary" size="sm" className="flex-1" disabled={noTeams} onClick={() => setDialog({ kind: 'add' })}>
              <Plus size={15} /> Add one
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'times' })} aria-label="Match times">
              <Clock size={15} /> Times
            </Button>
          </div>
        )}
        {multi && list.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3" role="tablist" aria-label="Filter by court">
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'all'}
              onClick={() => setCourtFilter('all')}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition',
                activeFilter === 'all' ? 'border-transparent bg-chip text-chip-ink' : 'border-line text-muted hover:bg-surface-2 hover:text-ink',
              )}
            >
              All ({list.length})
            </button>
            {filterCourts.map((c) => {
              const hasLive = liveMatchOnCourt(t, c) !== null;
              const selected = activeFilter === c;
              return (
                <button
                  key={c}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setCourtFilter(c)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition',
                    selected ? 'border-transparent bg-chip text-chip-ink' : 'border-line text-muted hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  {hasLive && <span className={cn('inline-flex', selected ? 'text-accent-ink' : 'text-accent')}><LiveDot /></span>}
                  {courtLabel(t, c)}
                </button>
              );
            })}
          </div>
        )}
        {list.length === 0 ? (
          <p className="px-4 pt-2 pb-4 text-sm text-muted">
            {editable ? 'No matches yet. Create matches makes the whole schedule from the teams; Add one adds a single match.' : 'The schedule appears here once it is set.'}
          </p>
        ) : visible.length === 0 ? (
          <p className="px-4 pt-3 pb-4 text-sm text-muted">No matches scheduled on {courtLabel(t, activeFilter as number)} yet.</p>
        ) : (
          <ol className="divide-y divide-line pt-2">
            {visible.map((m, i) => {
              const winner = matchWinner(m);
              // Finished and scored point by point: how the game went.
              const flow = m.status === 'completed' ? matchFlow(rallyGameOf(t, m)) : null;
              const overlaps =
                multi && m.status === 'scheduled'
                  ? scheduledOverlaps(t, { id: m.id, order: m.order, court: m.court, time: m.time, players: [...m.a, ...m.b] })
                  : [];
              return (
                <li key={m.id} className={cn('px-4 py-3', m.status === 'live' && 'bg-accent/5')}>
                  <div className="flex min-h-8 items-center gap-2">
                    <span className="font-score text-lg leading-none font-black tracking-wide">{matchCode(m.order)}</span>
                    {multi && <CourtPill t={t} court={m.court} />}
                    <span className="min-w-0 flex-1 truncate text-xs text-muted">
                      {m.time ? formatTime(m.time) : 'No time'} · {m.kind === 'doubles' ? 'Doubles' : 'Singles'}
                      {rulesFor(t, m).pointsToWin !== t.pointsToWin && ` · to ${rulesFor(t, m).pointsToWin}`}
                    </span>
                    {m.status === 'completed' && (
                      <span className="font-score tabular text-xl leading-none font-black">
                        {m.scoreA}–{m.scoreB}
                      </span>
                    )}
                    {m.status === 'live' && (
                      <Link to={hrefOf(m)}>
                        <Badge tone="live">
                          <LiveDot /> {m.scoreA}–{m.scoreB}
                        </Badge>
                      </Link>
                    )}
                    {m.status === 'scheduled' && editable && canStartAny && (
                      <Button size="sm" variant="secondary" disabled={startingId !== null} onClick={() => start(m)}>
                        <Play size={14} /> {startingId === m.id ? 'Starting…' : 'Start'}
                      </Button>
                    )}
                    {isAdmin && <Menu trigger={<MoreVertical size={18} />} items={actions(m, i)} label={`${matchCode(m.order)} actions`} />}
                  </div>
                  <Link to={hrefOf(m)} className="mt-1 block space-y-1 text-sm">
                    <SideNames t={t} team="a" ids={m.a} result={winner && (winner === 'a' ? 'won' : 'lost')} />
                    <SideNames t={t} team="b" ids={m.b} result={winner && (winner === 'b' ? 'won' : 'lost')} />
                  </Link>
                  {overlaps.length > 0 && (
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-warn">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                      <span>
                        Overlap:{' '}
                        {overlaps
                          .map((o) => `${listJoin(o.players.map(nameOf))} also in ${matchCode(o.match.order)} (${courtLabel(t, o.match.court)})`)
                          .join(' · ')}
                      </span>
                    </p>
                  )}
                  {flow && <ScoreFlow sides={tournamentSides(t)} flow={flow} />}
                </li>
              );
            })}
          </ol>
        )}
        {/* A second Add at the end, so a long schedule doesn't need scrolling back up. */}
        {editable && list.length >= 3 && (
          <div className="border-t border-line p-3">
            <Button size="sm" variant="secondary" block disabled={noTeams} onClick={() => setDialog({ kind: 'add' })}>
              <Plus size={15} /> Add {matchCode(nextOrder(t))}
            </Button>
          </div>
        )}
      </Card>

      {isAdmin && list.length > 0 && <PlayerCounts t={t} />}

      <EditHistory edits={t.edits} hrefOf={(n) => { const p = matchPath(t, n); return p ? href(p) : null; }} />

      <Dialog open={dialog?.kind === 'create'} onClose={close} title="Create matches">
        {dialog?.kind === 'create' && <CreateMatchesForm key={t.id} t={t} onDone={close} />}
      </Dialog>

      <Dialog open={dialog?.kind === 'add' || dialog?.kind === 'edit'} onClose={close} title={dialog?.kind === 'edit' ? `Change ${matchCode(dialog.m.order)}` : 'Add matches'}>
        {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
          <MatchForm key={dialog.kind === 'edit' ? dialog.m.id : `add-${withinCourt ?? 'all'}`} t={t} match={dialog.kind === 'edit' ? dialog.m : null} defaultCourt={withinCourt} onDone={close} />
        )}
      </Dialog>
      <Dialog open={dialog?.kind === 'times'} onClose={close} title="Match times">
        {dialog?.kind === 'times' && <TimesForm key={t.id} t={t} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'time'} onClose={close} title="Change the time">
        {dialog?.kind === 'time' && <MatchTimeForm key={dialog.m.id} t={t} m={dialog.m} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'score'} onClose={close} title={dialog?.kind === 'score' ? `${matchCode(dialog.m.order)} final score` : ''}>
        {dialog?.kind === 'score' && <ScoreForm key={dialog.m.id} t={t} m={dialog.m} onDone={close} />}
      </Dialog>
      <StartMatchDialog
        t={t}
        match={startPick}
        onPick={(court) => {
          if (startPick) void startOn(startPick, court);
        }}
        onClose={() => setStartPick(null)}
      />
      <Dialog
        open={confirm !== null}
        onClose={close}
        title={confirm ? `${confirm.kind === 'delete' ? 'Delete' : 'Reset'} ${matchCode(confirm.m.order)}?` : ''}
        footer={
          confirm && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={close}>
                Keep it
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (confirm.kind === 'delete') deleteTournamentMatch(t, confirm.m.id);
                  else resetTournamentMatch(t, confirm.m.id);
                  close();
                }}
              >
                {confirm.kind === 'delete' ? 'Delete match' : 'Reset'}
              </Button>
            </div>
          )
        }
      >
        {confirm && (
          <p className="text-sm">
            {confirm.kind === 'delete'
              ? 'The match is removed from the schedule and the later matches move up. Their times stay as they are.'
              : 'The score is cleared and the match goes back to not played.'}
          </p>
        )}
      </Dialog>
    </div>
  );
}
