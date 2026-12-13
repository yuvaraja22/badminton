import type { GroupMeta } from './types';

/** Default group slug for the original root-level Firestore collections and legacy links. */
export const DEFAULT_GROUP_SLUG = 'bangalore';
export const DEFAULT_GROUP_NAME = 'Bangalore';

/** Max length for a group's display name (also enforced by firestore.rules). */
export const MAX_GROUP_NAME = 40;

/**
 * Route segments reserved by legacy links, app chrome, and hosting rewrites.
 * Kept in sync with validGroupSlug() in firestore.rules.
 */
export const RESERVED_GROUP_SLUGS = new Set([
  'sessions',
  'tournaments',
  'leaderboard',
  'players',
  'me',
  'admin',
  'next',
  'groups',
  'api',
  'auth',
  'assets',
  'new',
  'login',
  'logout',
  'settings',
  'app',
  'sw',
  'manifest',
  'favicon',
  'icons',
  'static',
]);

const GROUP_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$/;

/** Built-in virtual metadata for the default root group when /groups/bangalore doesn't exist yet. */
export function defaultRootGroup(): GroupMeta {
  return {
    slug: DEFAULT_GROUP_SLUG,
    name: DEFAULT_GROUP_NAME,
    storage: 'root',
    archived: false,
    createdAt: 0,
  };
}

/** Suggest a clean URL slug from a group name: "Chennai Smashers!" → "chennai-smashers". */
export function slugifyGroupName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/g, '');
}

/** Check whether a slug is valid for a group URL (returns an error message, or null when valid). */
export function validateGroupSlug(raw: string): string | null {
  const slug = raw.trim().toLowerCase();
  if (!slug) return 'Enter a URL slug.';
  if (slug.length < 2 || slug.length > 30) return 'Slug must be 2 to 30 characters.';
  if (!GROUP_SLUG_RE.test(slug)) return 'Use lowercase letters, numbers, and hyphens (start and end with a letter or number).';
  if (RESERVED_GROUP_SLUGS.has(slug)) return `"${slug}" is a reserved URL name. Pick another slug.`;
  return null;
}

export function isValidGroupSlug(raw: string | undefined): raw is string {
  if (!raw) return false;
  return raw === raw.toLowerCase() && validateGroupSlug(raw) === null;
}

/** Build an absolute in-app path inside a group: groupHref('chennai', '/sessions/1') → '/chennai/sessions/1'. */
export function groupHref(slug: string, path = ''): string {
  if (!path || path === '/') return `/${slug}`;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `/${slug}${clean}`;
}

/** Display name for a group: prefers a custom Settings groupName over the default fallback. */
export function displayGroupName(group: Pick<GroupMeta, 'name'>, configGroupName: string, defaultConfigName = 'Badminton'): string {
  const custom = configGroupName.trim();
  if (custom && custom !== defaultConfigName) return custom;
  return group.name;
}

// ---------------------------------------------------------------- local visited-groups memory

export interface VisitedGroup {
  slug: string;
  name: string;
  lastVisitedAt: number;
}

const LAST_GROUP_KEY = 'badminton.lastGroup';
const VISITED_GROUPS_KEY = 'badminton.visitedGroups';

const listeners = new Set<() => void>();
let visitedCache: VisitedGroup[] | null = null;

function notify() {
  visitedCache = null;
  for (const fn of listeners) fn();
}

export function subscribeVisitedGroups(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === VISITED_GROUPS_KEY || e.key === LAST_GROUP_KEY) notify();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

export function getLastGroupSlug(): string {
  try {
    const raw = localStorage.getItem(LAST_GROUP_KEY);
    if (raw && isValidGroupSlug(raw)) return raw;
  } catch {
    // Storage unavailable (private browsing / SSR / tests).
  }
  return DEFAULT_GROUP_SLUG;
}

export function getVisitedGroups(): VisitedGroup[] {
  if (visitedCache) return visitedCache;
  try {
    const raw = localStorage.getItem(VISITED_GROUPS_KEY);
    if (!raw) {
      visitedCache = [];
      return visitedCache;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      visitedCache = [];
      return visitedCache;
    }
    visitedCache = parsed
      .filter((x): x is VisitedGroup => typeof x?.slug === 'string' && isValidGroupSlug(x.slug) && typeof x?.name === 'string')
      .map((x) => ({ slug: x.slug, name: x.name, lastVisitedAt: typeof x.lastVisitedAt === 'number' ? x.lastVisitedAt : 0 }))
      .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
    return visitedCache;
  } catch {
    visitedCache = [];
    return visitedCache;
  }
}

/** Remember a visited active group so '/' resumes it and multi-group users see the switcher. */
export function recordVisitedGroup(slug: string, name: string, archived = false) {
  if (!isValidGroupSlug(slug)) return;
  try {
    if (archived) {
      // Don't trap '/' on an archived group.
      if (localStorage.getItem(LAST_GROUP_KEY) === slug) {
        localStorage.removeItem(LAST_GROUP_KEY);
      }
      return;
    }
    localStorage.setItem(LAST_GROUP_KEY, slug);
    const prev = getVisitedGroups().filter((g) => g.slug !== slug);
    const next: VisitedGroup[] = [{ slug, name: name.trim() || slug, lastVisitedAt: Date.now() }, ...prev].slice(0, 20);
    localStorage.setItem(VISITED_GROUPS_KEY, JSON.stringify(next));
    notify();
  } catch {
    // Ignore storage failures.
  }
}

/** Forget a deleted or missing group from local history so '/' never gets stuck on it. */
export function forgetVisitedGroup(slug: string) {
  try {
    if (localStorage.getItem(LAST_GROUP_KEY) === slug) {
      localStorage.removeItem(LAST_GROUP_KEY);
    }
    const prev = getVisitedGroups();
    const next = prev.filter((g) => g.slug !== slug);
    if (next.length !== prev.length) {
      localStorage.setItem(VISITED_GROUPS_KEY, JSON.stringify(next));
      notify();
    }
  } catch {
    // Ignore storage failures.
  }
}
