import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Session } from '../types';
import { useGroup } from './context';
import { toSession } from './convert';
import { groupRefs } from './groupScope';

interface SessionState {
  key: string | undefined;
  session: Session | null;
  error: string | null;
}

/** Live view of one session document; every device sees edits as they happen. */
export function useSession(id: string | undefined) {
  const { group } = useGroup();
  const key = id ? `${group.slug}:${id}` : undefined;
  const [state, setState] = useState<SessionState>({ key: undefined, session: null, error: null });

  useEffect(() => {
    if (!id || !key) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.sessions, id),
      (snap) => setState({ key, session: snap.exists() ? toSession(snap.id, snap.data()) : null, error: null }),
      (e) => setState({ key, session: null, error: e.message }),
    );
  }, [id, key, group.slug, group.storage]);

  const current = state.key === key;
  return {
    session: current ? state.session : null,
    loading: !current,
    error: current ? state.error : null,
  };
}
