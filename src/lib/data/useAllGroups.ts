import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { DEFAULT_GROUP_SLUG, defaultRootGroup } from '../groups';
import type { GroupMeta } from '../types';
import { toGroupMeta } from './convert';
import { groupsCol } from './groupScope';

/**
 * Live list of every group (super-admins only; always includes Bangalore even before its registry doc exists).
 * Non-super-admins never subscribe to /groups.
 */
export function useAllGroups(enabled: boolean): GroupMeta[] | null {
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
      () => setGroups([defaultRootGroup()]),
    );
  }, [enabled]);

  return enabled ? groups : null;
}
