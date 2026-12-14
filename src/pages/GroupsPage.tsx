import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import {
  Archive,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Layers,
  LogIn,
  LogOut,
  MoreVertical,
  Pencil,
  Plus,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useUserAuth } from '../lib/data/context';
import {
  addAdmin,
  addSuperAdmin,
  checkGroupEmpty,
  createGroup,
  deleteEmptyGroup,
  listAdmins,
  listSuperAdmins,
  removeAdmin,
  removeSuperAdmin,
  updateGroupMeta,
  type GroupContentCheck,
} from '../lib/data/mutations';
import { useAllGroups } from '../lib/data/useAllGroups';
import { usingEmulators } from '../lib/firebase';
import {
  DEFAULT_GROUP_SLUG,
  forgetVisitedGroup,
  getLastGroupSlug,
  getVisitedGroups,
  groupHref,
  MAX_GROUP_NAME,
  recordVisitedGroup,
  slugifyGroupName,
  subscribeVisitedGroups,
  validateGroupSlug,
} from '../lib/groups';
import { shareLink } from '../lib/share';
import { toast } from '../lib/toast';
import type { GroupMeta } from '../lib/types';
import { SignInButton, ThemeMenu } from '../components/layout/HeaderControls';
import { Logo } from '../components/Logo';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, Empty, Notice, PageTitle, Spinner } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../components/ui/Field';
import { Menu } from '../components/ui/Menu';
import { Toaster } from '../components/ui/Toaster';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function GroupsShell({ children }: { children: React.ReactNode }) {
  const { user, isSuperAdmin, signOut, loading } = useUserAuth();
  const backSlug = getLastGroupSlug();

  const initial = (user?.displayName || user?.email || '?').charAt(0).toUpperCase();

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-header/80 pt-[env(safe-area-inset-top)] text-header-ink backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-2 px-4">
          <Link to={groupHref(backSlug)} className="group flex min-w-0 items-center gap-2.5" aria-label="Back to group">
            <Logo className="size-9 shrink-0 drop-shadow-[0_4px_10px_rgb(17_98_75/0.35)] transition group-hover:-rotate-6" />
            <span className="flex min-w-0 items-baseline gap-1.5 text-[1.18rem] leading-none font-extrabold tracking-[-0.04em]">
              <span className="truncate">Badminton</span>
              <span className="font-score -rotate-3 rounded-md bg-volt px-1.5 py-0.5 text-[0.9rem] font-black tracking-[0.06em] text-volt-ink uppercase">Stats</span>
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1">
            {usingEmulators && <span className="mr-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">Emulator</span>}
            <ThemeMenu />
            {!loading &&
              (user ? (
                <Menu
                  label="Account"
                  trigger={
                    <span className="inline-flex size-9 items-center justify-center rounded-full bg-chip text-sm font-extrabold text-chip-ink">
                      {initial}
                    </span>
                  }
                  items={[
                    {
                      label: `${user.email}${isSuperAdmin ? ' · owner' : ''}`,
                      icon: <ShieldCheck size={16} className={isSuperAdmin ? 'text-good' : 'text-muted'} />,
                      onClick: () => undefined,
                    },
                    { label: 'Sign out', icon: <LogOut size={16} />, onClick: () => void signOut() },
                  ]}
                />
              ) : (
                <SignInButton />
              ))}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pt-5 pb-16">
        <Link to={groupHref(backSlug)} className="mb-2 inline-flex items-center gap-1 rounded-full py-1 pr-3 text-sm font-semibold text-muted hover:text-ink">
          <ChevronLeft size={16} /> Back to /{backSlug}
        </Link>
        {children}
      </main>
      <Toaster />
    </div>
  );
}

function CreateGroupDialog({
  open,
  onClose,
  existingSlugs,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  existingSlugs: Set<string>;
  onCreated: (g: GroupMeta) => void;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [points, setPoints] = useState(21);
  const [adminsText, setAdminsText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedSlug = slug.trim().toLowerCase();
  const slugErr = normalizedSlug ? validateGroupSlug(normalizedSlug) : null;
  const duplicate = normalizedSlug && existingSlugs.has(normalizedSlug) ? `/${normalizedSlug} is already taken.` : null;

  const submit = async () => {
    setError(null);
    const adminEmails = adminsText
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    setBusy(true);
    try {
      const created = await createGroup({
        name,
        slug: normalizedSlug,
        pointsToWin: points,
        adminEmails,
      });
      toast(`Created ${created.name} (/${created.slug})`, 'success');
      setName('');
      setSlug('');
      setSlugEdited(false);
      setPoints(21);
      setAdminsText('');
      onCreated(created);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Create a new group">
      <div className="space-y-4">
        <Field label="Group name" hint="Shown in the header and session titles (e.g. Chennai).">
          <Input
            value={name}
            maxLength={MAX_GROUP_NAME}
            placeholder="Chennai"
            autoFocus
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!slugEdited) setSlug(slugifyGroupName(v));
            }}
          />
        </Field>

        <Field
          label="URL slug"
          hint={`Link will be ${window.location.origin}/${normalizedSlug || 'your-slug'}`}
        >
          <Input
            value={slug}
            maxLength={30}
            placeholder="chennai"
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
            }}
          />
          {(slugErr ?? duplicate) && <p className="mt-1 text-xs font-medium text-bad">{slugErr ?? duplicate}</p>}
        </Field>

        <Field label="Default game length">
          <Select value={points} onChange={(e) => setPoints(Number(e.target.value))}>
            {[11, 15, 21].map((p) => (
              <option key={p} value={p}>
                {p} points
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Initial group admin email(s)"
          hint="Optional. Comma or newline separated Google emails. They can add players, run sessions, and add co-admins for this group."
        >
          <Textarea
            value={adminsText}
            onChange={(e) => setAdminsText(e.target.value)}
            rows={2}
            placeholder="friend1@gmail.com, friend2@gmail.com"
          />
        </Field>

        {error && <Notice tone="bad">{error}</Notice>}

        <Button block disabled={busy || !name.trim() || !normalizedSlug || Boolean(slugErr || duplicate)} onClick={() => void submit()}>
          {busy ? 'Creating…' : 'Create group'}
        </Button>
      </div>
    </Dialog>
  );
}

function GroupAdminsBody({ group }: { group: GroupMeta }) {
  const [admins, setAdmins] = useState<string[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const target = { slug: group.slug, storage: group.storage };

  useEffect(() => {
    let alive = true;
    listAdmins({ slug: group.slug, storage: group.storage })
      .then((list) => alive && setAdmins(list))
      .catch((e) => {
        if (alive) {
          toast(`Couldn't load admins: ${(e as Error).message}`, 'error');
          setAdmins([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [group.slug, group.storage]);

  const refresh = async () => {
    const list = await listAdmins(target);
    setAdmins(list);
  };

  const add = async () => {
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) return toast('Enter a valid email address', 'error');
    setBusy(true);
    try {
      await addAdmin(value, target);
      setEmail('');
      toast(`${value} is now an admin for ${group.name}`, 'success');
      await refresh();
    } catch (e) {
      toast(`Couldn't add admin: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {group.archived && <Notice tone="warn">Unarchive this group before adding or removing admins.</Notice>}
      <p className="text-sm text-muted">
        Group admins can manage players, sessions, tournaments, and co-admins for <strong>{group.name}</strong> only.
      </p>
      {admins === null ? (
        <Spinner label="Loading admins…" />
      ) : admins.length === 0 ? (
        <p className="text-sm text-muted">No group admins yet (you still have access as app owner).</p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
          {admins.map((a) => (
            <li key={a} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="truncate">{a}</span>
              {!group.archived && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Remove ${a}`}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await removeAdmin(a, target);
                      await refresh();
                    } catch (e) {
                      toast((e as Error).message, 'error');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Trash2 size={15} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!group.archived && (
        <div className="flex gap-2">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="friend@gmail.com"
            aria-label="New group admin email"
          />
          <Button variant="secondary" disabled={busy} onClick={() => void add()}>
            <UserPlus size={16} /> Add
          </Button>
        </div>
      )}
    </div>
  );
}

function GroupAdminsDialog({ group, onClose }: { group: GroupMeta | null; onClose: () => void }) {
  return (
    <Dialog open={group !== null} onClose={onClose} title={group ? `${group.name} · Admins` : 'Admins'}>
      {group && <GroupAdminsBody key={group.slug} group={group} />}
    </Dialog>
  );
}

function RenameGroupDialog({ group, onClose }: { group: GroupMeta | null; onClose: () => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!group || !name.trim()) return;
    setBusy(true);
    try {
      await updateGroupMeta(group, { name: name.trim() });
      toast(`Renamed to ${name.trim()}`, 'success');
      onClose();
    } catch (e) {
      toast(`Couldn't rename: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={group !== null} onClose={onClose} title="Rename group">
      {group && (
        <div className="space-y-4">
          <Field label="Group name" hint={`The URL slug /${group.slug} stays the same so shared links keep working.`}>
            <Input value={name} maxLength={MAX_GROUP_NAME} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Button block disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      )}
    </Dialog>
  );
}

function DeleteGroupBody({ group, onClose }: { group: GroupMeta; onClose: () => void }) {
  const [status, setStatus] = useState<'checking' | 'done' | 'error'>('checking');
  const [check, setCheck] = useState<{ empty: boolean; has: GroupContentCheck } | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    checkGroupEmpty({ slug: group.slug, storage: group.storage })
      .then((res) => {
        if (!alive) return;
        setCheck(res);
        setStatus('done');
      })
      .catch((e) => {
        if (!alive) return;
        toast(`Couldn't check group data: ${(e as Error).message}`, 'error');
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [group.slug, group.storage]);

  const nonEmptyLabels = check
    ? Object.entries(check.has)
        .filter(([, v]) => v)
        .map(([k]) => k)
    : [];

  const confirmDelete = async () => {
    setBusy(true);
    try {
      await deleteEmptyGroup(group);
      forgetVisitedGroup(group.slug);
      toast(`Deleted /${group.slug}`, 'success');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'checking') return <Spinner label="Checking whether this group is empty…" />;
  if (status === 'error' || !check) {
    return <Notice tone="bad">Couldn't verify whether this group is empty. Try again in a moment.</Notice>;
  }
  if (!check.empty) {
    return (
      <div className="space-y-3 text-sm">
        <Notice tone="warn">
          <strong>{group.name}</strong> still has data ({nonEmptyLabels.join(', ')}), so it can't be deleted.
        </Notice>
        <p className="text-muted">Archive the group instead to hide it and make it read-only without losing any match history.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm">
      <p>
        <strong>{group.name}</strong> (<code>/{group.slug}</code>) has no players, sessions, tournaments, or plans, so it's safe to remove.
      </p>
      <Field label={`Type "${group.slug}" to confirm`}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={group.slug} autoFocus />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" disabled={busy || typed.trim().toLowerCase() !== group.slug} onClick={() => void confirmDelete()}>
          {busy ? 'Deleting…' : 'Delete permanently'}
        </Button>
      </div>
    </div>
  );
}

function DeleteGroupDialog({ group, onClose }: { group: GroupMeta | null; onClose: () => void }) {
  return (
    <Dialog open={group !== null} onClose={onClose} title={group ? `Delete ${group.name}?` : 'Delete group'}>
      {group && <DeleteGroupBody key={group.slug} group={group} onClose={onClose} />}
    </Dialog>
  );
}

function SuperAdminsCard() {
  const { user } = useUserAuth();
  const [owners, setOwners] = useState<string[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const me = user?.email?.toLowerCase();

  const refresh = () =>
    listSuperAdmins()
      .then(setOwners)
      .catch((e) => toast(`Couldn't load owners: ${(e as Error).message}`, 'error'));

  useEffect(() => {
    void refresh();
  }, []);

  const add = async () => {
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) return toast('Enter a valid email address', 'error');
    setBusy(true);
    try {
      await addSuperAdmin(value);
      setEmail('');
      toast(`${value} is now an app owner`, 'success');
      await refresh();
    } catch (e) {
      toast(`Couldn't add owner: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="App owners (super-admins)"
        subtitle="Can create, archive, and manage all groups, and step into any group as an admin for support."
        action={<ShieldCheck size={18} className="text-muted" />}
      />
      <div className="space-y-3 p-4">
        {owners === null ? (
          <Spinner label="Loading owners…" />
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {owners.map((a) => (
              <li key={a} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="truncate">
                  {a} {a === me && <span className="text-muted">(you)</span>}
                </span>
                {a !== me && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`Remove ${a}`}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await removeSuperAdmin(a);
                        await refresh();
                      } catch (e) {
                        toast((e as Error).message, 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@gmail.com" aria-label="New owner email" />
          <Button variant="secondary" disabled={busy} onClick={() => void add()}>
            <UserPlus size={16} /> Add
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function GroupsPage() {
  const { user, isSuperAdmin, loading, signIn } = useUserAuth();
  const allGroups = useAllGroups();
  const visited = useSyncExternalStore(subscribeVisitedGroups, getVisitedGroups, () => []);
  const [createOpen, setCreateOpen] = useState(false);
  const [adminsFor, setAdminsFor] = useState<GroupMeta | null>(null);
  const [renaming, setRenaming] = useState<GroupMeta | null>(null);
  const [archiving, setArchiving] = useState<GroupMeta | null>(null);
  const [deleting, setDeleting] = useState<GroupMeta | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Groups · Badminton Stats';
  }, []);

  if (loading) {
    return (
      <GroupsShell>
        <Spinner />
      </GroupsShell>
    );
  }

  if (!isSuperAdmin) {
    const publicActive = allGroups
      ? allGroups.filter((g) => !g.archived).map((g) => ({ slug: g.slug, name: g.name }))
      : visited;
    const lastSlug = getLastGroupSlug();
    return (
      <GroupsShell>
        <div className="space-y-4">
          {publicActive.length > 0 && (
            <Card>
              <CardHeader
                title="Groups"
                subtitle="Pick a group to open. This device remembers whichever group you open last."
                action={<Layers size={18} className="text-muted" />}
              />
              <ul className="divide-y divide-line pt-1">
                {publicActive.map((g) => (
                  <li key={g.slug}>
                    <Link
                      to={groupHref(g.slug)}
                      onClick={() => recordVisitedGroup(g.slug, g.name, false)}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2"
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-bold">{g.name}</span>
                          {publicActive.length > 1 && g.slug === lastSlug && <Badge tone="info">Last opened</Badge>}
                        </span>
                        <span className="block text-xs text-muted">/{g.slug}</span>
                      </span>
                      <ChevronRight size={18} className="shrink-0 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!user ? (
            <Empty icon={<LogIn size={28} />} title="Sign in to manage groups">
              <p>App owners can create new badminton groups and assign group admins here.</p>
              <Button className="mt-3" onClick={() => signIn(usingEmulators ? 'admin@example.com' : undefined)}>
                Sign in with Google
              </Button>
            </Empty>
          ) : (
            <Empty icon={<ShieldAlert size={28} />} title="Owner access required">
              <p>
                {user.email} isn't listed as an app owner. Group admins can still manage their own group from its Admin tab.
              </p>
            </Empty>
          )}
        </div>
      </GroupsShell>
    );
  }

  const groups = allGroups ?? [];
  const active = groups.filter((g) => !g.archived);
  const archivedList = groups.filter((g) => g.archived);
  const existingSlugs = new Set(groups.map((g) => g.slug));

  const shareGroup = (g: GroupMeta) =>
    shareLink({
      title: `${g.name} · Badminton Stats`,
      text: `${g.name} badminton scores, match planner and leaderboards:`,
      url: `${window.location.origin}${groupHref(g.slug)}`,
    });

  const toggleArchive = async (g: GroupMeta, nextArchived: boolean) => {
    setBusySlug(g.slug);
    try {
      await updateGroupMeta(g, { archived: nextArchived });
      toast(nextArchived ? `${g.name} archived (read-only)` : `${g.name} is active again`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <GroupsShell>
      <div className="space-y-5">
        <PageTitle
          title="Groups"
          subtitle="Each group has its own isolated players, stats, ratings, and admins."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> New group
            </Button>
          }
        />

        <Card>
          <CardHeader
            title={`Active groups (${active.length})`}
            subtitle="Everyone can switch between active groups in the header; each phone reopens its last-used group."
            action={<Layers size={18} className="text-muted" />}
          />
          {allGroups === null ? (
            <div className="p-4">
              <Spinner label="Loading groups…" />
            </div>
          ) : (
            <ul className="divide-y divide-line pt-1">
              {active.map((g) => {
                const isRoot = g.storage === 'root' || g.slug === DEFAULT_GROUP_SLUG;
                return (
                  <li key={g.slug} className="flex items-center gap-2 px-4 py-3">
                    <Link
                      to={groupHref(g.slug)}
                      onClick={() => recordVisitedGroup(g.slug, g.name, false)}
                      className="min-w-0 flex-1 group"
                    >
                      <span className="flex items-center gap-2">
                        <span className="truncate font-bold group-hover:underline">{g.name}</span>
                        {isRoot && <Badge tone="info">Default</Badge>}
                      </span>
                      <span className="block truncate text-xs text-muted">/{g.slug}</span>
                    </Link>
                    <Button variant="ghost" size="sm" onClick={() => shareGroup(g)} aria-label={`Share ${g.name} link`}>
                      <Share2 size={15} />
                    </Button>
                    <Link
                      to={groupHref(g.slug)}
                      onClick={() => recordVisitedGroup(g.slug, g.name, false)}
                      aria-label={`Open ${g.name}`}
                    >
                      <Button variant="secondary" size="sm">
                        Open <ExternalLink size={14} />
                      </Button>
                    </Link>
                    <Menu
                      label={`${g.name} actions`}
                      trigger={<MoreVertical size={18} />}
                      items={[
                        { label: 'Manage admins', icon: <Users size={16} />, onClick: () => setAdminsFor(g) },
                        { label: 'Rename group', icon: <Pencil size={16} />, onClick: () => setRenaming(g) },
                        { label: 'Archive (read-only)', icon: <Archive size={16} />, onClick: () => setArchiving(g) },
                        ...(!isRoot
                          ? [{ label: 'Delete empty group', icon: <Trash2 size={16} />, danger: true, onClick: () => setDeleting(g) }]
                          : []),
                      ]}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {archivedList.length > 0 && (
          <Card>
            <CardHeader
              title={`Archived (${archivedList.length})`}
              subtitle="Read-only and hidden from switchers. Unarchive anytime to resume play."
              action={<Archive size={18} className="text-muted" />}
            />
            <ul className="divide-y divide-line pt-1">
              {archivedList.map((g) => {
                const isRoot = g.storage === 'root' || g.slug === DEFAULT_GROUP_SLUG;
                return (
                  <li key={g.slug} className="flex flex-wrap items-center gap-2 px-4 py-3">
                    <Link to={groupHref(g.slug)} className="min-w-0 flex-1 group">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-bold text-muted group-hover:underline">{g.name}</span>
                        <Badge>Archived</Badge>
                      </span>
                      <span className="block truncate text-xs text-muted">/{g.slug}</span>
                    </Link>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busySlug === g.slug}
                      onClick={() => void toggleArchive(g, false)}
                    >
                      <ArchiveRestore size={15} /> Unarchive
                    </Button>
                    {!isRoot && (
                      <Button variant="ghost" size="sm" aria-label={`Delete ${g.name}`} onClick={() => setDeleting(g)}>
                        <Trash2 size={15} />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        <SuperAdminsCard />
      </div>

      <CreateGroupDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        existingSlugs={existingSlugs}
        onCreated={() => undefined}
      />
      <GroupAdminsDialog group={adminsFor} onClose={() => setAdminsFor(null)} />
      <RenameGroupDialog key={renaming?.slug ?? 'none'} group={renaming} onClose={() => setRenaming(null)} />
      <DeleteGroupDialog group={deleting} onClose={() => setDeleting(null)} />
      <Dialog
        open={archiving !== null}
        onClose={() => setArchiving(null)}
        title={archiving ? `Archive ${archiving.name}?` : 'Archive group'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setArchiving(null)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={!archiving || busySlug === archiving.slug}
              onClick={async () => {
                const target = archiving;
                setArchiving(null);
                if (target) await toggleArchive(target, true);
              }}
            >
              <Archive size={15} /> Archive
            </Button>
          </div>
        }
      >
        <p className="text-sm">
          <strong>{archiving?.name}</strong> will become read-only: everyone with the link can still view past sessions and stats, but nobody can add matches or edit profiles until you unarchive it.
        </p>
      </Dialog>
    </GroupsShell>
  );
}
