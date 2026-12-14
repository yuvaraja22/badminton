import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { onSnapshot } from 'firebase/firestore';
import { Layers } from 'lucide-react';
import { AuthProvider } from '../../lib/data/AuthProvider';
import { useUserAuth } from '../../lib/data/context';
import { toGroupMeta } from '../../lib/data/convert';
import { DataProvider } from '../../lib/data/DataProvider';
import { GroupProvider } from '../../lib/data/GroupProvider';
import { groupMetaDoc } from '../../lib/data/groupScope';
import { useAllGroups } from '../../lib/data/useAllGroups';
import {
  DEFAULT_GROUP_SLUG,
  defaultRootGroup,
  forgetVisitedGroup,
  getVisitedGroups,
  groupHref,
  isValidGroupSlug,
} from '../../lib/groups';
import type { GroupMeta } from '../../lib/types';
import { Logo } from '../Logo';
import { Button } from '../ui/Button';
import { Empty, Spinner } from '../ui/Card';
import { Toaster } from '../ui/Toaster';
import { AppShell } from './AppShell';
import { SignInButton, ThemeMenu } from './HeaderControls';

interface LookupState {
  slug: string;
  group: GroupMeta | null;
  error: string | null;
}

function StandaloneShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useUserAuth();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-header/80 pt-[env(safe-area-inset-top)] text-header-ink backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-2 px-4">
          <Link to={groupHref(DEFAULT_GROUP_SLUG)} className="group flex min-w-0 items-center gap-2.5" aria-label="Badminton Stats">
            <Logo className="size-9 shrink-0 drop-shadow-[0_4px_10px_rgb(17_98_75/0.35)] transition group-hover:-rotate-6" />
            <span className="flex min-w-0 items-baseline gap-1.5 text-[1.2rem] leading-none font-extrabold tracking-[-0.04em]">
              <span className="truncate">Badminton</span>
              <span className="font-score -rotate-3 rounded-md bg-volt px-1.5 py-0.5 text-[0.95rem] font-black tracking-[0.06em] text-volt-ink uppercase">Stats</span>
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeMenu />
            {!loading && !user && <SignInButton />}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-8 pb-16">{children}</main>
      <Toaster />
    </div>
  );
}

function GroupNotFound({ slug, error }: { slug: string; error?: string | null }) {
  const { isSuperAdmin } = useUserAuth();
  const allGroups = useAllGroups();
  const options = allGroups
    ? allGroups.filter((g) => !g.archived && g.slug !== slug).map((g) => ({ slug: g.slug, name: g.name }))
    : getVisitedGroups().filter((g) => g.slug !== slug);
  return (
    <StandaloneShell>
      <Empty title={error ? "Couldn't load this group" : 'Group not found'}>
        {error ? (
          <p>{error}</p>
        ) : (
          <p>
            No badminton group exists at <code>/{slug}</code>. Pick an active group below or check the link you were sent.
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {options.length > 0 ? (
            options.slice(0, 6).map((g) => (
              <Link key={g.slug} to={groupHref(g.slug)}>
                <Button variant="secondary" size="sm">
                  Open {g.name}
                </Button>
              </Link>
            ))
          ) : (
            <Link to={groupHref(DEFAULT_GROUP_SLUG)}>
              <Button variant="secondary" size="sm">
                Go to Bangalore
              </Button>
            </Link>
          )}
          {isSuperAdmin && (
            <Link to="/groups">
              <Button size="sm">
                <Layers size={15} /> Manage groups
              </Button>
            </Link>
          )}
        </div>
      </Empty>
    </StandaloneShell>
  );
}

/**
 * Validates the /:group URL parameter, loads its metadata from /groups/{slug} (defaulting to the
 * built-in Bangalore root group when /groups/bangalore hasn't been created yet), and mounts the
 * group-scoped providers + AppShell.
 */
export function GroupGate() {
  const { group: rawParam = '' } = useParams();
  const location = useLocation();
  const lower = rawParam.toLowerCase();
  const valid = isValidGroupSlug(lower);
  const isDefault = lower === DEFAULT_GROUP_SLUG;
  const [state, setState] = useState<LookupState | null>(null);

  useEffect(() => {
    if (!valid || rawParam !== lower) return;
    return onSnapshot(
      groupMetaDoc(lower),
      (snap) => {
        if (snap.exists()) {
          const meta = toGroupMeta(lower, snap.data());
          // Default root group always uses root storage.
          setState({ slug: lower, group: isDefault ? { ...meta, storage: 'root' } : meta, error: null });
        } else if (isDefault) {
          setState({ slug: lower, group: defaultRootGroup(), error: null });
        } else {
          forgetVisitedGroup(lower);
          setState({ slug: lower, group: null, error: null });
        }
      },
      (e) => {
        if (isDefault) {
          setState({ slug: lower, group: defaultRootGroup(), error: null });
        } else {
          setState({ slug: lower, group: null, error: e.message });
        }
      },
    );
  }, [valid, rawParam, lower, isDefault]);

  // Normalize uppercase group slugs like /Chennai → /chennai preserving subpaths & queries.
  if (rawParam && rawParam !== lower && valid) {
    const rest = location.pathname.slice(1 + rawParam.length);
    return <Navigate to={`/${lower}${rest}${location.search}${location.hash}`} replace />;
  }

  if (!valid) {
    return <GroupNotFound slug={rawParam} />;
  }

  // Bangalore renders immediately with default metadata while /groups/bangalore syncs in the background.
  const current = state?.slug === lower ? state : null;
  if (!current && !isDefault) {
    return (
      <StandaloneShell>
        <Spinner label="Loading group…" />
      </StandaloneShell>
    );
  }

  const meta = current ? current.group : defaultRootGroup();
  if (!meta) {
    return <GroupNotFound slug={lower} error={current?.error} />;
  }

  return (
    <GroupProvider key={meta.slug} group={meta}>
      <AuthProvider>
        <DataProvider>
          <AppShell />
        </DataProvider>
      </AuthProvider>
    </GroupProvider>
  );
}
