import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { DEFAULT_GROUP_SLUG, defaultRootGroup } from '../groups';
import type { GroupMeta } from '../types';
import { toGroupMeta } from './convert';
import { groupsCol } from './groupScope';

/**
 * Live list of every group (always includes Bangalore even before its registry doc exists).
 * Returns null while loading or if /groups cannot be listed yet (e.g. before updated rules deploy),
 * letting callers fall back gracefully to locally visited groups.
 */
export function useAllGroups(enabled = true): GroupMeta[] | null {
  const [groups, setGroups] = useState<GroupMeta[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      groupsCol,
      (snap) => {
        const list = snap.docs.map((d) => toGroupMeta(d.id, d.data()));
        if (!list.some((g) => g.slug === DEFAULT_GROUP_SLUG)) {
          list.push(defaultRootGroup());
        }
        list.sort((a, b) => {
          if (a.slug === DEFAULT_GROUP_SLUG) return -1;
          if (b.slug === DEFAULT_GROUP_SLUG) return 1;
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
        setGroups(list);
      },
      (err) => {
        setGroups(err.code === 'permission-denied' ? null : [defaultRootGroup()]);
      },
    );
  }, [enabled]);

  return enabled ? groups : null;
}
