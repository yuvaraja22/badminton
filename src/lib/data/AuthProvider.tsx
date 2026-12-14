import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import type { LinkClaim } from '../types';
import { AuthContext, useGroup, useUserAuth, type AuthValue } from './context';
import { toClaim } from './convert';
import { groupRefs } from './groupScope';

/** Group-scoped permissions: combines app-wide user + super-admin with this group's admins, links, and claims. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { user, isSuperAdmin, loading: userLoading, signIn, signOut } = useUserAuth();
  const { group } = useGroup();
  const [adminFor, setAdminFor] = useState<{ key: string; isAdmin: boolean } | null>(null);
  const [linkFor, setLinkFor] = useState<{ key: string; playerId: string | null } | null>(null);
  const [claimFor, setClaimFor] = useState<{ key: string; claim: LinkClaim | null } | null>(null);

  const email = user?.email?.toLowerCase() ?? null;
  const key = email ? `${group.slug}:${email}` : null;

  // Admin = an admins/{email} document exists in this group. Listening means a newly added co-admin
  // gets edit rights without signing in again.
  useEffect(() => {
    if (!email || !key) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.admins, email),
      (snap) => setAdminFor({ key, isAdmin: snap.exists() }),
      () => setAdminFor({ key, isAdmin: false }),
    );
  }, [email, key, group.slug, group.storage]);

  // Player = a links/{email} document in this group points this Google account at a player profile.
  useEffect(() => {
    if (!email || !key) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.links, email),
      (snap) => setLinkFor({ key, playerId: snap.exists() ? String(snap.data().playerId ?? '') || null : null }),
      () => setLinkFor({ key, playerId: null }),
    );
  }, [email, key, group.slug, group.storage]);

  // A "This is me" request waiting for a group admin (only while there's no link yet).
  const linked = Boolean(key && linkFor?.key === key && linkFor.playerId);
  useEffect(() => {
    if (!email || !key || linked) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.claims, email),
      (snap) => setClaimFor({ key, claim: snap.exists() ? toClaim(email, snap.data()) : null }),
      () => setClaimFor({ key, claim: null }),
    );
  }, [email, key, linked, group.slug, group.storage]);

  const value = useMemo<AuthValue>(() => {
    const adminKnown = !key || adminFor?.key === key;
    const isGroupAdmin = Boolean(key && adminFor?.key === key && adminFor.isAdmin);
    const canManage = isSuperAdmin || isGroupAdmin;
    return {
      user,
      isAdmin: !group.archived && canManage,
      isGroupAdmin,
      isSuperAdmin,
      canManage,
      playerId: key && linkFor?.key === key ? linkFor.playerId : null,
      claim: key && !linked && claimFor?.key === key ? claimFor.claim : null,
      loading: userLoading || !adminKnown,
      signIn,
      signOut,
    };
  }, [user, key, adminFor, linkFor, claimFor, linked, userLoading, isSuperAdmin, group.archived, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
