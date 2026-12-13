import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import { groupHref } from '../groups';
import type { GroupMeta } from '../types';
import { GroupContext, type GroupValue } from './context';
import { setActiveGroupTarget } from './groupScope';

/** Provides the active group metadata and URL helpers, and binds Firestore mutations to this group. */
export function GroupProvider({ group, children }: { group: GroupMeta; children: ReactNode }) {
  useLayoutEffect(() => {
    setActiveGroupTarget({ slug: group.slug, storage: group.storage });
    return () => {
      setActiveGroupTarget(null);
    };
  }, [group.slug, group.storage]);

  const value = useMemo<GroupValue>(
    () => ({
      group,
      slug: group.slug,
      archived: group.archived,
      href: (path = '') => groupHref(group.slug, path),
      fullUrl: (path = '') => `${window.location.origin}${groupHref(group.slug, path)}`,
    }),
    [group],
  );

  return <GroupContext.Provider value={value}>{children}</GroupContext.Provider>;
}
