import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GROUP_SLUG,
  displayGroupName,
  groupHref,
  isValidGroupSlug,
  RESERVED_GROUP_SLUGS,
  slugifyGroupName,
  validateGroupSlug,
} from './groups';

describe('group slug helpers', () => {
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
});
