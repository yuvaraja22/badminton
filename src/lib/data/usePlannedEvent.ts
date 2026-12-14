import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import type { PlannedSession } from '../types';
import { useGroup } from './context';
import { toPlanned } from './convert';
import { groupRefs } from './groupScope';

interface PlanState {
  key: string | undefined;
  plan: PlannedSession | null;
  error: string | null;
}

/** Live view of one planned session or tournament, whatever became of it (an invite link outlives the plan). */
export function usePlannedEvent(id: string | undefined) {
  const { group } = useGroup();
  const key = id ? `${group.slug}:${id}` : undefined;
  const [state, setState] = useState<PlanState>({ key: undefined, plan: null, error: null });

  useEffect(() => {
    if (!id || !key) return;
    const refs = groupRefs({ slug: group.slug, storage: group.storage });
    return onSnapshot(
      doc(refs.events, id),
      (snap) => setState({ key, plan: snap.exists() ? toPlanned(snap.id, snap.data()) : null, error: null }),
      (e) => setState({ key, plan: null, error: e.message }),
    );
  }, [id, key, group.slug, group.storage]);

  const current = state.key === key;
  return {
    plan: current ? state.plan : null,
    loading: !current,
    error: current ? state.error : null,
  };
}
