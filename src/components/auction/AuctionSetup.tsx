import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Crown, Gavel, Link2, UserPlus } from 'lucide-react';
import { useHoldUpdates } from '../../lib/appUpdate';
import { cn } from '../../lib/cn';
import { useData } from '../../lib/data/context';
import { createAuction, createPlayer, listPlayerLinks, setPlayerLink } from '../../lib/data/mutations';
import { TEAM_KEYS } from '../../lib/engine/auction';
import { establishedLevel } from '../../lib/engine/rating';
import { oneDecimal } from '../../lib/format';
import { levelName } from '../../lib/levels';
import { confusablePair, TEAM_COLOR_KEYS, TEAM_COLORS } from '../../lib/teamColors';
import { toast } from '../../lib/toast';
import type { AuctionMode, AuctionOrder, PlayerId, TeamColor, TeamKey, Tournament } from '../../lib/types';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader, Notice } from '../ui/Card';
import { Field, Input, Select, Toggle } from '../ui/Field';
import { Segmented } from '../ui/Segmented';

type PoolRole = 'pool' | 'both' | 'out';

interface TeamDraft {
  name: string;
  color: TeamColor;
  captainId: PlayerId;
  purse: string;
}

const MODE_INFO: Record<AuctionMode, string> = {
  open: 'Captains outbid each other live using quick increments or custom amounts. Passing sells immediately to the leader.',
  sealed: 'Both captains lock in a secret bid (or Pass). Bids stay strictly hidden until both submit, then reveal automatically.',
};

const ORDER_INFO: Record<AuctionOrder, string> = {
  random: 'Players are shuffled so nobody knows who is coming up next.',
  rating: 'Highest-rated players go on the block first.',
  manual: 'You pick which player from the pool goes on the block next.',
};

const toInt = (s: string, fallback: number): number => {
  if (s.trim() === '') return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
};

/**
 * Admin setup form for launching a live player auction on a Team Tournament.
 * Configures teams, playing captains (with linked Google account checks), bidding mode,
 * purses, base prices (with optional per-player overrides), and the bidding pool.
 */
export function AuctionSetup({ t }: { t: Tournament }) {
  // Never auto-reload the PWA while an admin is filling out auction setup.
  useHoldUpdates(true);

  const { players, playersById, nameOf, ratings } = useData();
  const invitedSet = useMemo(() => new Set(t.invited), [t.invited]);
  const existingSet = useMemo(() => new Set([...t.teams.a.players, ...t.teams.b.players]), [t.teams.a.players, t.teams.b.players]);
  const eligiblePlayers = useMemo(
    () => players.filter((p) => (p.active && !p.guest) || invitedSet.has(p.id) || existingSet.has(p.id)),
    [players, invitedSet, existingSet],
  );

  const [links, setLinks] = useState<Record<PlayerId, string> | null>(null);
  const [linkDrafts, setLinkDrafts] = useState<Record<TeamKey, string>>({ a: '', b: '' });
  const [linkingTeam, setLinkingTeam] = useState<TeamKey | null>(null);

  useEffect(() => {
    let alive = true;
    listPlayerLinks()
      .then((m) => alive && setLinks(m))
      .catch(() => alive && setLinks({}));
    return () => {
      alive = false;
    };
  }, []);

  const [teams, setTeams] = useState<Record<TeamKey, TeamDraft>>(() => {
    const capA = t.teams.a.players[0] ?? '';
    // Avoid selecting the same player as both captains if a common player is first on both lists.
    const capB = t.teams.b.players.find((id) => id !== capA) ?? '';
    return {
      a: { name: t.teams.a.name ?? '', color: t.teams.a.color, captainId: capA, purse: '1000' },
      b: { name: t.teams.b.name ?? '', color: t.teams.b.color, captainId: capB, purse: '1000' },
    };
  });
  const [mode, setMode] = useState<AuctionMode>('open');
  const [order, setOrder] = useState<AuctionOrder>('random');
  const [sharedPurse, setSharedPurse] = useState('1000');
  const [customPurses, setCustomPurses] = useState(false);
  const [defaultBase, setDefaultBase] = useState('50');
  const [minIncrement, setMinIncrement] = useState('10');

  const [roles, setRoles] = useState<Record<PlayerId, PoolRole>>(() => {
    const init: Record<PlayerId, PoolRole> = {};
    for (const p of eligiblePlayers) {
      if (invitedSet.size > 0) {
        init[p.id] = invitedSet.has(p.id) ? 'pool' : 'out';
      } else if (existingSet.size > 0) {
        const inA = t.teams.a.players.includes(p.id);
        const inB = t.teams.b.players.includes(p.id);
        init[p.id] = inA && inB ? 'both' : inA || inB ? 'pool' : 'out';
      } else {
        init[p.id] = 'pool';
      }
    }
    return init;
  });
  const [priceOverrides, setPriceOverrides] = useState<Record<PlayerId, string>>({});
  const [newName, setNewName] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const captainIds = useMemo(() => new Set([teams.a.captainId, teams.b.captainId].filter(Boolean)), [teams.a.captainId, teams.b.captainId]);

  const roleOf = useCallback(
    (id: PlayerId): PoolRole => roles[id] ?? (invitedSet.size > 0 ? (invitedSet.has(id) ? 'pool' : 'out') : 'pool'),
    [roles, invitedSet],
  );

  const nonCaptainPlayers = useMemo(() => eligiblePlayers.filter((p) => !captainIds.has(p.id)), [eligiblePlayers, captainIds]);
  const poolIds = useMemo(() => nonCaptainPlayers.filter((p) => roleOf(p.id) === 'pool').map((p) => p.id), [nonCaptainPlayers, roleOf]);
  const commonIds = useMemo(() => nonCaptainPlayers.filter((p) => roleOf(p.id) === 'both').map((p) => p.id), [nonCaptainPlayers, roleOf]);

  const groups = useMemo(() => {
    if (invitedSet.size === 0) return [{ title: null, rows: nonCaptainPlayers }];
    const inList = nonCaptainPlayers.filter((p) => invitedSet.has(p.id));
    const rest = nonCaptainPlayers.filter((p) => !invitedSet.has(p.id));
    return [
      { title: `Said they're in (${inList.length})`, rows: inList },
      { title: 'Everyone else', rows: rest },
    ].filter((g) => g.rows.length > 0);
  }, [nonCaptainPlayers, invitedSet]);

  const targetPicks = Math.floor(poolIds.length / 2);
  const oddExtra = poolIds.length % 2;

  const strengthOf = (id: PlayerId) => establishedLevel(ratings.get(id)) ?? playersById.get(id)?.level ?? 3;
  const ratingText = (id: PlayerId) => {
    const r = establishedLevel(ratings.get(id));
    return r !== null ? `Rating ${oneDecimal(r)}` : levelName(playersById.get(id)?.level ?? 3);
  };

  const updateTeam = (k: TeamKey, patch: Partial<TeamDraft>) => {
    setError(null);
    setTeams((prev) => ({ ...prev, [k]: { ...prev[k], ...patch } }));
  };

  const linkCaptainEmail = async (k: TeamKey) => {
    const captainId = teams[k].captainId;
    const email = linkDrafts[k].trim().toLowerCase();
    if (!captainId || !email || !email.includes('@')) return toast('Enter a valid Google email address.', 'error');
    const alreadyOwner = Object.entries(links ?? {}).find(([pid, em]) => em === email && pid !== captainId);
    if (alreadyOwner) return toast(`That email is already linked to ${nameOf(alreadyOwner[0])}.`, 'error');
    setLinkingTeam(k);
    try {
      await setPlayerLink(captainId, email, links?.[captainId] ?? null);
      setLinks((prev) => ({ ...(prev ?? {}), [captainId]: email }));
      setLinkDrafts((prev) => ({ ...prev, [k]: '' }));
      toast(`${nameOf(captainId)} linked to ${email}`, 'success');
    } catch (e) {
      toast(`Couldn't link account: ${(e as Error).message}`, 'error');
    } finally {
      setLinkingTeam(null);
    }
  };

  const addNewPlayer = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (players.some((p) => p.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      return toast(`${trimmed} already exists. Pick them in the list.`, 'error');
    }
    const id = createPlayer({ name: trimmed, level: 3 });
    setRoles((r) => ({ ...r, [id]: 'pool' }));
    setNewName('');
  };

  const linksLoading = links === null;
  const unlinkedCaptains = useMemo(() => {
    if (links === null) return [];
    return TEAM_KEYS.filter((k) => teams[k].captainId && !links[teams[k].captainId]);
  }, [links, teams]);

  const missingReason = !teams.a.captainId || !teams.b.captainId
    ? 'Pick a playing captain for both teams.'
    : teams.a.captainId === teams.b.captainId
      ? 'Choose two different captains.'
      : poolIds.length < 2
        ? 'Keep at least 2 players in the bidding pool.'
        : linksLoading
          ? 'Checking linked Google accounts…'
          : unlinkedCaptains.length > 0
            ? 'Link a Google email for both captains above so they can bid from their phones.'
            : null;

  const start = async () => {
    setError(null);
    if (missingReason) return setError(missingReason);
    const defaultBasePrice = toInt(defaultBase, 50);
    const inc = Math.max(1, toInt(minIncrement, 10));
    const purseA = toInt(customPurses ? teams.a.purse : sharedPurse, 1000);
    const purseB = toInt(customPurses ? teams.b.purse : sharedPurse, 1000);
    const basePriceOverrides: Record<PlayerId, number> = {};
    for (const id of poolIds) {
      const raw = priceOverrides[id]?.trim();
      if (raw) {
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < 0) {
          return setError(`Base price for ${nameOf(id)} must be a whole number (0 or more).`);
        }
        basePriceOverrides[id] = parsed;
      }
    }
    setStarting(true);
    try {
      await createAuction({
        tournamentId: t.id,
        mode,
        order,
        defaultBasePrice,
        minIncrement: inc,
        teams: {
          a: { name: teams.a.name.trim() || null, color: teams.a.color, captainId: teams.a.captainId, startPurse: purseA },
          b: { name: teams.b.name.trim() || null, color: teams.b.color, captainId: teams.b.captainId, startPurse: purseB },
        },
        pool: poolIds,
        basePriceOverrides,
        commonPlayers: commonIds,
        strengthOf,
        nameOf,
      });
      toast('Live auction started', 'success');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {TEAM_KEYS.map((k) => {
          const other: TeamKey = k === 'a' ? 'b' : 'a';
          const td = teams[k];
          const fill = TEAM_COLORS[td.color].fill;
          const label = td.name.trim() || (k === 'a' ? 'Team A' : 'Team B');
          const linkedEmail = td.captainId ? links?.[td.captainId] : undefined;
          return (
            <Card key={k} className="overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 font-bold text-white" style={{ background: fill }}>
                <span className="truncate">{label}</span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold opacity-90">
                  <Crown size={13} /> Playing captain
                </span>
              </div>
              <div className="space-y-3 p-4">
                <Field label="Team name (optional)">
                  <Input value={td.name} maxLength={30} placeholder={k === 'a' ? 'Team A' : 'Team B'} onChange={(e) => updateTeam(k, { name: e.target.value })} />
                </Field>
                <div>
                  <span className="mb-1.5 block text-sm font-semibold">Colour</span>
                  <div className="flex flex-wrap gap-2">
                    {TEAM_COLOR_KEYS.map((c) => {
                      const on = td.color === c;
                      const taken = teams[other].color === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          disabled={taken}
                          aria-pressed={on}
                          aria-label={`${TEAM_COLORS[c].label}${taken ? ' (used by other team)' : ''}`}
                          onClick={() => updateTeam(k, { color: c })}
                          className={cn(
                            'inline-flex size-8 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-surface transition disabled:opacity-20',
                            on && 'ring-2 ring-ink',
                          )}
                          style={{ background: TEAM_COLORS[c].fill }}
                        >
                          {on && <Check size={15} strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Field label="Captain" hint="Automatically joins this team for free and bids from their phone.">
                  <Select value={td.captainId} onChange={(e) => updateTeam(k, { captainId: e.target.value })}>
                    <option value="">Choose captain…</option>
                    {eligiblePlayers.map((p) => (
                      <option key={p.id} value={p.id} disabled={p.id === teams[other].captainId}>
                        {p.name} ({ratingText(p.id)})
                      </option>
                    ))}
                  </Select>
                </Field>
                {td.captainId && links !== null && (
                  linkedEmail ? (
                    <div className="flex items-center gap-1.5 text-xs text-good">
                      <Check size={14} className="shrink-0" />
                      <span className="truncate">Linked: {linkedEmail}</span>
                    </div>
                  ) : (
                    <div className="space-y-2 rounded-2xl border border-warn/30 bg-warn-bg/60 p-2.5">
                      <p className="text-xs font-medium text-warn">
                        {nameOf(td.captainId)} needs a linked Google email to bid from their phone.
                      </p>
                      <div className="flex gap-1.5">
                        <Input
                          type="email"
                          inputMode="email"
                          autoCapitalize="none"
                          value={linkDrafts[k]}
                          onChange={(e) => setLinkDrafts((prev) => ({ ...prev, [k]: e.target.value }))}
                          placeholder="captain@gmail.com"
                          aria-label={`${nameOf(td.captainId)}'s Google email`}
                          className="h-9 text-xs"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              linkCaptainEmail(k);
                            }
                          }}
                        />
                        <Button size="sm" variant="secondary" disabled={linkingTeam === k || !linkDrafts[k].trim()} onClick={() => linkCaptainEmail(k)}>
                          <Link2 size={14} /> Link
                        </Button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {confusablePair(teams.a.color, teams.b.color) && (
        <Notice tone="warn">
          {TEAM_COLORS[teams.a.color].label} and {TEAM_COLORS[teams.b.color].label.toLowerCase()} can be hard to tell apart. Blue and orange work for everyone.
        </Notice>
      )}

      <Card>
        <CardHeader title="Auction rules" />
        <div className="space-y-4 p-4">
          <div>
            <span className="mb-1.5 block text-sm font-semibold">Bidding style</span>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'open', label: 'Open ascending' },
                { value: 'sealed', label: 'Sealed bid' },
              ]}
            />
            <p className="mt-1.5 text-xs text-muted">{MODE_INFO[mode]}</p>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-semibold">Player order</span>
            <Segmented
              value={order}
              onChange={setOrder}
              options={[
                { value: 'random', label: 'Random' },
                { value: 'rating', label: 'Best first' },
                { value: 'manual', label: 'Manual' },
              ]}
            />
            <p className="mt-1.5 text-xs text-muted">{ORDER_INFO[order]}</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label={customPurses ? 'Default purse' : 'Starting purse'}>
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                placeholder="1000"
                value={sharedPurse}
                onChange={(e) => {
                  setSharedPurse(e.target.value);
                  if (!customPurses) {
                    setTeams((prev) => ({
                      a: { ...prev.a, purse: e.target.value },
                      b: { ...prev.b, purse: e.target.value },
                    }));
                  }
                }}
              />
            </Field>
            <Field label="Base price">
              <Input type="number" inputMode="numeric" min={0} step={1} placeholder="50" value={defaultBase} onChange={(e) => setDefaultBase(e.target.value)} />
            </Field>
            <Field label="Min increment">
              <Input type="number" inputMode="numeric" min={1} step={1} placeholder="10" value={minIncrement} onChange={(e) => setMinIncrement(e.target.value)} />
            </Field>
          </div>

          <Toggle
            checked={customPurses}
            onChange={(on) => {
              setCustomPurses(on);
              if (on) {
                setTeams((prev) => ({
                  a: { ...prev.a, purse: prev.a.purse || sharedPurse },
                  b: { ...prev.b, purse: prev.b.purse || sharedPurse },
                }));
              }
            }}
            label="Set different starting purses per team"
          />

          {customPurses && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={`${teams.a.name.trim() || 'Team A'} purse`}>
                <Input type="number" inputMode="numeric" min={0} step={1} placeholder="1000" value={teams.a.purse} onChange={(e) => updateTeam('a', { purse: e.target.value })} />
              </Field>
              <Field label={`${teams.b.name.trim() || 'Team B'} purse`}>
                <Input type="number" inputMode="numeric" min={0} step={1} placeholder="1000" value={teams.b.purse} onChange={(e) => updateTeam('b', { purse: e.target.value })} />
              </Field>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Bidding pool"
          subtitle={
            poolIds.length >= 2
              ? `${poolIds.length} in pool → ${targetPicks} pick${targetPicks === 1 ? '' : 's'} per team (+ captains = ${targetPicks + 1} each)${oddExtra ? ' · 1 odd player resolved at the end' : ''}${commonIds.length ? ` · ${commonIds.length} on both teams` : ''}.`
              : 'Pick at least 2 players for the bidding pool (captains are automatically excluded).'
          }
        />
        {groups.map((g) => (
          <div key={g.title ?? 'all'} className="px-2 pt-2">
            {g.title && <h3 className="kicker px-2 pt-2 pb-1">{g.title}</h3>}
            <ul className="divide-y divide-line">
              {g.rows.map((p) => {
                const r = roleOf(p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-2.5 px-2 py-2">
                    <Avatar name={p.name} photo={p.photo} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold leading-tight">{p.name}</p>
                      <p className="text-xs text-muted">{ratingText(p.id)}</p>
                    </div>
                    {r === 'pool' && (
                      <div className="flex items-center gap-1 text-xs text-muted">
                        <span aria-hidden>Base</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={1}
                          aria-label={`Base price for ${p.name}`}
                          placeholder={defaultBase || '50'}
                          value={priceOverrides[p.id] ?? ''}
                          onChange={(e) => setPriceOverrides((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          className="h-8 w-16 rounded-full border border-line bg-surface-2 px-2.5 text-center text-xs font-semibold text-ink outline-none focus:border-primary"
                        />
                      </div>
                    )}
                    <div role="radiogroup" aria-label={`${p.name}'s auction role`} className="flex shrink-0 rounded-full border border-line bg-surface-2 p-0.5">
                      {(
                        [
                          { v: 'pool', l: 'Pool' },
                          { v: 'both', l: 'Both' },
                          { v: 'out', l: 'Out' },
                        ] as { v: PoolRole; l: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.v}
                          type="button"
                          role="radio"
                          aria-checked={r === opt.v}
                          onClick={() => setRoles((prev) => ({ ...prev, [p.id]: opt.v }))}
                          className={cn(
                            'h-7 rounded-full px-2.5 text-xs font-semibold transition',
                            r === opt.v ? 'bg-chip text-chip-ink shadow-sm' : 'text-muted hover:text-ink',
                          )}
                        >
                          {opt.l}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <div className="flex gap-2 border-t border-line p-4">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addNewPlayer();
              }
            }}
            placeholder="Add new player to pool"
            aria-label="New player's name"
          />
          <Button variant="secondary" onClick={addNewPlayer} disabled={!newName.trim()}>
            <UserPlus size={16} /> Add
          </Button>
        </div>
      </Card>

      {error && <Notice tone="bad">{error}</Notice>}

      <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-xs text-muted">
        <span>{missingReason ?? 'Equal squads enforced with automatic max-bid reserve protection.'}</span>
        <Badge tone="info">{mode === 'open' ? 'Open' : 'Sealed'}</Badge>
      </div>

      <Button size="lg" block disabled={starting || Boolean(missingReason)} onClick={start}>
        <Gavel size={18} /> {starting ? 'Starting auction…' : linksLoading ? 'Checking accounts…' : 'Start live auction'}
      </Button>
    </div>
  );
}
