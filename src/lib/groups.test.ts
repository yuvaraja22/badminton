import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GROUP_SLUG,
  displayGroupName,
  forgetVisitedGroup,
  getLastGroupSlug,
  getVisitedGroups,
  groupHref,
  isValidGroupSlug,
  recordVisitedGroup,
  RESERVED_GROUP_SLUGS,
  slugifyGroupName,
  validateGroupSlug,
} from './groups';

function mockLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

describe('group slug helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('slugifies group names into clean URL segments', () => {
    expect(slugifyGroupName('Chennai')).toBe('chennai');
    expect(slugifyGroupName('Chennai Smashers!!')).toBe('chennai-smashers');
    expect(slugifyGroupName('  HSR Layout  2026 ')).toBe('hsr-layout-2026');
    expect(slugifyGroupName('Café Club')).toBe('cafe-club');
  });

  it('validates normal slugs and rejects reserved or malformed ones', () => {
    expect(validateGroupSlug('bangalore')).toBeNull();
    expect(validateGroupSlug('chennai')).toBeNull();
    expect(validateGroupSlug('chennai-east-2')).toBeNull();
    expect(validateGroupSlug('a1')).toBeNull();

    expect(validateGroupSlug('')).not.toBeNull();
    expect(validateGroupSlug('a')).not.toBeNull();
    expect(validateGroupSlug('-chennai')).not.toBeNull();
    expect(validateGroupSlug('chennai-')).not.toBeNull();
    expect(validateGroupSlug('chennai_club')).not.toBeNull();
    expect(validateGroupSlug('a'.repeat(31))).not.toBeNull();

    for (const reserved of ['sessions', 'tournaments', 'players', 'leaderboard', 'admin', 'me', 'next', 'groups']) {
      expect(RESERVED_GROUP_SLUGS.has(reserved)).toBe(true);
      expect(validateGroupSlug(reserved)).not.toBeNull();
      expect(isValidGroupSlug(reserved)).toBe(false);
    }

    expect(isValidGroupSlug('Chennai')).toBe(false); // must be lowercase in URLs
    expect(isValidGroupSlug('chennai')).toBe(true);
    expect(isValidGroupSlug(DEFAULT_GROUP_SLUG)).toBe(true);
  });

  it('builds group-prefixed paths cleanly', () => {
    expect(groupHref('chennai')).toBe('/chennai');
    expect(groupHref('chennai', '/')).toBe('/chennai');
    expect(groupHref('chennai', '/sessions/s1')).toBe('/chennai/sessions/s1');
    expect(groupHref('chennai', 'players/vikram')).toBe('/chennai/players/vikram');
    expect(groupHref('bangalore', '/leaderboard?range=all')).toBe('/bangalore/leaderboard?range=all');
  });

  it('chooses the display name from custom settings or group metadata', () => {
    expect(displayGroupName({ name: 'Bangalore' }, 'Badminton')).toBe('Bangalore');
    expect(displayGroupName({ name: 'Bangalore' }, 'Indiranagar Club')).toBe('Indiranagar Club');
    expect(displayGroupName({ name: 'Chennai' }, 'Chennai')).toBe('Chennai');
    expect(displayGroupName({ name: 'Chennai' }, '')).toBe('Chennai');
  });

  it('remembers the last-opened active group and handles archived or deleted groups safely', () => {
    mockLocalStorage();

    // Defaults to Bangalore on a fresh device.
    expect(getLastGroupSlug()).toBe(DEFAULT_GROUP_SLUG);

    // Switching to Chennai saves it as the last opened group.
    recordVisitedGroup('bangalore', 'Bangalore');
    recordVisitedGroup('chennai', 'Chennai');
    expect(getLastGroupSlug()).toBe('chennai');
    expect(getVisitedGroups().map((g) => g.slug)).toEqual(['chennai', 'bangalore']);

    // Switching back to Bangalore updates the remembered group.
    recordVisitedGroup('bangalore', 'Bangalore');
    expect(getLastGroupSlug()).toBe('bangalore');

    // Visiting an archived group does not trap '/' on it, and archiving the remembered group clears it.
    recordVisitedGroup('chennai', 'Chennai');
    expect(getLastGroupSlug()).toBe('chennai');
    recordVisitedGroup('chennai', 'Chennai', true);
    expect(getLastGroupSlug()).toBe(DEFAULT_GROUP_SLUG);

    // Forgetting a deleted group removes it from both lastGroup and visited history.
    recordVisitedGroup('chennai', 'Chennai');
    expect(getLastGroupSlug()).toBe('chennai');
    forgetVisitedGroup('chennai');
    expect(getLastGroupSlug()).toBe(DEFAULT_GROUP_SLUG);
    expect(getVisitedGroups().map((g) => g.slug)).toEqual(['bangalore']);
  });
});
