import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import type { LinkClaim } from '../types';
import { useGroup } from './context';
import { toClaim } from './convert';
import { groupRefs } from './groupScope';

/** "This is me" requests waiting for an admin in this group, oldest first (admins only; null while loading). */
export function useLinkClaims(enabled: boolean): LinkClaim[] | null {
  const { group } = useGroup();
  const [state, setState] = useState<{ slug: string; claims: LinkClaim[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      refs.claims,
      (snap) =>
        setState({
          slug: group.slug,
          claims: snap.docs
            .map((d) => toClaim(d.id, d.data()))
            .filter((c): c is LinkClaim => c !== null)
            .sort((a, b) => a.at - b.at),
        }),
      () => setState({ slug: group.slug, claims: [] }),
    );
  }, [enabled, group.slug, group.storage]);
  return enabled && state?.slug === group.slug ? state.claims : null;
}
