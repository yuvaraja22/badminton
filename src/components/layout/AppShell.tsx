import clsx from 'clsx';
import { Suspense, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import {
  Archive,
  CalendarDays,
  ChevronDown,
  Home,
  Layers,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trophy,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth, useData, useGroup } from '../../lib/data/context';
import { useAllGroups } from '../../lib/data/useAllGroups';
import { useLinkClaims } from '../../lib/data/useClaims';
import { usingEmulators } from '../../lib/firebase';
import { displayGroupName, getVisitedGroups, groupHref, recordVisitedGroup, subscribeVisitedGroups } from '../../lib/groups';
import { DockSnowman } from '../DockSnowman';
import { OpenInAppTip } from '../InstallCard';
import { Logo } from '../Logo';
import { SyncPill } from '../SyncPill';
import { Button } from '../ui/Button';
import { Notice, Spinner } from '../ui/Card';
import { Menu, type MenuItem } from '../ui/Menu';
import { Toaster } from '../ui/Toaster';
import { SignInButton, ThemeMenu } from './HeaderControls';

function AccountButton() {
  const { user, isAdmin, isSuperAdmin, playerId, claim, signOut, loading } = useAuth();
  const { nameOf } = useData();
  const { href } = useGroup();
  const navigate = useNavigate();
  if (loading && !user) return null;
  if (!user) return <SignInButton />;
  const initial = (user.displayName || user.email || '?').charAt(0).toUpperCase();
  const roleTag = loading ? '' : isSuperAdmin ? ' · owner' : isAdmin ? ' · admin' : playerId ? '' : ' · viewer';
  return (
    <Menu
      label="Account"
      trigger={
        <span className="inline-flex size-9 items-center justify-center rounded-full bg-chip text-sm font-extrabold text-chip-ink">
          {initial}
        </span>
      }
      items={[
        {
          label: `${user.email}${roleTag}`,
          icon: <ShieldCheck size={16} className={isAdmin || isSuperAdmin ? 'text-good' : 'text-muted'} />,
          onClick: () => undefined,
        },
        ...(playerId
          ? [{ label: `My stats (${nameOf(playerId)})`, icon: <UserRound size={16} />, onClick: () => navigate(href('/me')) }]
          : [{ label: claim ? 'Link request sent' : 'Link my player profile', icon: <UserRound size={16} />, onClick: () => navigate(href('/me')) }]),
        ...(isSuperAdmin ? [{ label: 'Manage groups', icon: <Layers size={16} />, onClick: () => navigate('/groups') }] : []),
        { label: 'Sign out', icon: <LogOut size={16} />, onClick: () => void signOut() },
      ]}
    />
  );
}

/** Header brand showing the active group's name, with a switcher dropdown whenever multiple active groups exist (or for super-admins). */
function GroupBrand() {
  const { group, slug, href } = useGroup();
  const { config } = useData();
  const { isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const visited = useSyncExternalStore(subscribeVisitedGroups, getVisitedGroups, () => []);
  const allGroups = useAllGroups();

  const label = displayGroupName(group, config.groupName);

  // Everyone sees all active groups (+ current if archived), falling back to locally visited groups while loading.
  const switcherOptions: { slug: string; name: string; archived?: boolean }[] = (() => {
    if (allGroups) {
      return allGroups
        .filter((g) => !g.archived || g.slug === slug)
        .map((g) => ({ slug: g.slug, name: g.slug === slug ? label : g.name, archived: g.archived }));
    }
    const map = new Map<string, { slug: string; name: string }>();
    for (const v of visited) map.set(v.slug, { slug: v.slug, name: v.slug === slug ? label : v.name });
    if (!map.has(slug)) map.set(slug, { slug, name: label });
    return [...map.values()];
  })();

  const showSwitcher = isSuperAdmin || switcherOptions.length > 1;

  if (!showSwitcher) {
    return (
      <Link to={href('/')} className="group flex min-w-0 items-center gap-2.5" aria-label={`${label}, home`}>
        <Logo className="size-9 shrink-0 drop-shadow-[0_4px_10px_rgb(17_98_75/0.35)] transition group-hover:-rotate-6" />
        <span className="flex min-w-0 items-baseline gap-1.5 text-[1.18rem] leading-none font-extrabold tracking-[-0.04em]">
          <span className="truncate">{label}</span>
          <span className="font-score -rotate-3 rounded-md bg-volt px-1.5 py-0.5 text-[0.9rem] font-black tracking-[0.06em] text-volt-ink uppercase">Stats</span>
        </span>
      </Link>
    );
  }

  const menuItems: MenuItem[] = [
    ...switcherOptions.map((g) => ({
      label: g.archived ? `${g.name} (archived)` : g.name,
      checked: g.slug === slug,
      onClick: () => {
        if (g.slug !== slug) {
          recordVisitedGroup(g.slug, g.name, Boolean(g.archived));
          navigate(groupHref(g.slug));
        }
      },
    })),
    ...(isSuperAdmin ? [{ label: 'Manage groups', icon: <Layers size={16} />, onClick: () => navigate('/groups') }] : []),
  ];

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Link to={href('/')} className="group shrink-0" aria-label={`${label}, home`}>
        <Logo className="size-9 drop-shadow-[0_4px_10px_rgb(17_98_75/0.35)] transition group-hover:-rotate-6" />
      </Link>
      <Menu
        label="Switch group"
        align="left"
        triggerClassName="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full py-1 pr-2 pl-1.5 text-header-ink hover:bg-surface-2"
        trigger={
          <span className="flex min-w-0 items-center gap-1.5 text-[1.15rem] leading-none font-extrabold tracking-[-0.04em]">
            <span className="truncate">{label}</span>
            <ChevronDown size={16} className="shrink-0 text-muted" />
          </span>
        }
        items={menuItems}
      />
    </div>
  );
}

/** Live updates stopped (a listener failed): say so, and offer to reconnect. */
function ConnectionBanner() {
  const { connectionError, retry } = useData();
  if (!connectionError) return null;
  return (
    <Notice tone="warn" className="mb-4 flex items-center justify-between gap-3">
      <span>Live updates stopped: {connectionError}. You're seeing what was last loaded.</span>
      <Button variant="secondary" size="sm" onClick={retry} className="shrink-0">
        <RefreshCw size={14} /> Try again
      </Button>
    </Notice>
  );
}

function ArchivedBanner() {
  const { archived } = useGroup();
  const { isSuperAdmin } = useAuth();
  if (!archived) return null;
  return (
    <Notice tone="warn" className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2">
        <Archive size={16} className="shrink-0" />
        <span>This group is archived and read-only.</span>
      </span>
      {isSuperAdmin && (
        <Link to="/groups" className="text-sm font-semibold underline">
          Manage in Groups
        </Link>
      )}
    </Notice>
  );
}

export function AppShell() {
  const { href } = useGroup();
  const { isAdmin, canManage, playerId } = useAuth();
  // A dot on Admin while someone is waiting to be linked to their profile.
  const claims = useLinkClaims(isAdmin);
  // Tournaments are listed under Play along with sessions.
  const inTournaments = useLocation().pathname.startsWith(href('/tournaments'));
  const sessionsTo = href('/sessions');
  const items = [
    { to: href('/'), label: 'Home', icon: Home, end: true },
    { to: sessionsTo, label: 'Play', icon: CalendarDays },
    { to: href('/leaderboard'), label: 'Leaders', icon: Trophy },
    { to: href('/players'), label: 'Players', icon: Users },
    ...(playerId ? [{ to: href('/me'), label: 'Me', icon: UserRound }] : []),
    ...(canManage ? [{ to: href('/admin'), label: 'Admin', icon: ShieldCheck, dot: Boolean(claims?.length) }] : []),
  ];
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-header/80 pt-[env(safe-area-inset-top)] text-header-ink backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-2 px-4">
          <GroupBrand />
          <div className="flex shrink-0 items-center gap-1">
            {usingEmulators && <span className="mr-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">Emulator</span>}
            <SyncPill />
            <ThemeMenu />
            <AccountButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
        <ArchivedBanner />
        <ConnectionBanner />
        <OpenInAppTip />
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Floating dock: the active tab is a volt pill. */}
      <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Main">
        <div className="pointer-events-auto relative mx-auto flex max-w-md gap-0.5 rounded-full border border-white/5 bg-dock p-1.5 text-dock-ink shadow-[0_18px_40px_-12px_rgb(6_14_11/0.6)]">
          <DockSnowman />
          {items.map(({ to, label, icon: Icon, end, dot }: (typeof items)[number] & { end?: boolean; dot?: boolean }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[10.5px] font-bold tracking-tight transition',
                  isActive || (inTournaments && to === sessionsTo) ? 'bg-volt text-volt-ink shadow-[0_6px_16px_-6px_var(--volt)]' : 'hover:text-white',
                )
              }
            >
              <span className="relative">
                <Icon size={21} strokeWidth={2.1} />
                {dot && <span className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-accent ring-2 ring-dock" aria-label="Waiting for you" />}
              </span>
              <span className="max-w-full truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <Toaster />
      <ScrollRestoration />
    </div>
  );
}
