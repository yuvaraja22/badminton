import { oneDecimal } from './format';
import { levelName } from './levels';
import type { Lineup, Match, PlayerId, Session } from './types';

export interface LineupOption {
  id: PlayerId;
  label: string;
  level: number;
}

/**
 * Session players for the lineup pickers, e.g. "Anu · Intermediate High", "Vikram · Rating 4.7" or
 * "Yuva · Advanced Low – resting". `skills` (from the queue plan) replaces the session level, as the scheduler does.
 */
export function lineupOptions(
  session: Session,
  nameOf: (id: PlayerId) => string,
  onlyAvailable = false,
  skills?: Record<PlayerId, number>,
): LineupOption[] {
  return Object.entries(session.attendees)
    .filter(([, a]) => !onlyAvailable || a.status === 'available')
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([id, a]) => {
      const level = skills?.[id] ?? a.level;
      const shown = level !== a.level ? `Rating ${oneDecimal(level)}` : levelName(a.level);
      return { id, level, label: `${nameOf(id)} · ${shown}${a.status === 'available' ? '' : a.status === 'resting' ? ' – resting' : ' – left'}` };
    });
}

export function lineupComplete(l: Lineup): boolean {
  const ids = [...l.teamA, ...l.teamB];
  return ids.every(Boolean) && new Set(ids).size === 4;
}

export type ScoreCheck = { ok: true; scoreA: number | null; scoreB: number | null } | { ok: false; message: string };

/** Parse the two score boxes. Final results need two different numbers; stopped-early games may be blank or level. */
export function checkScores(a: string, b: string, status: Match['status']): ScoreCheck {
  const parse = (v: string) => (v.trim() === '' ? null : Number(v));
  const scoreA = parse(a);
  const scoreB = parse(b);
  for (const v of [scoreA, scoreB]) {
    if (v !== null && (!Number.isInteger(v) || v < 0 || v > 99)) return { ok: false, message: 'Scores must be whole numbers from 0 to 99.' };
  }
  if (status === 'completed') {
    if (scoreA === null || scoreB === null) return { ok: false, message: 'Enter both scores.' };
    if (scoreA === scoreB) return { ok: false, message: "A finished game can't be a draw. Tick “Stopped early” if it wasn't completed." };
  }
  return { ok: true, scoreA, scoreB };
}

export interface ScoreDraft {
  base: string;
  value: string;
}

/**
 * Resolve a controlled score input against the saved score: keep the user's draft while the saved
 * value still matches what they started editing from, and adopt the new saved value when it changes
 * externally (e.g. from the Edit dialog or another admin).
 */
export function resolveScoreDraft(saved: number | null, draft: ScoreDraft | null): string {
  const base = saved?.toString() ?? '';
  return draft && draft.base === base ? draft.value : base;
}

/** Canonical "A-B" key for two valid integer score inputs (so "05" and "5" match), or null if incomplete/invalid. */
export function scorePairKey(a: string, b: string): string | null {
  const check = checkScores(a, b, 'live');
  if (!check.ok || check.scoreA === null || check.scoreB === null) return null;
  return `${check.scoreA}-${check.scoreB}`;
}
