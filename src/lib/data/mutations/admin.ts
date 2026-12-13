import { deleteDoc, doc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import type { AppConfig, LinkClaim, PlayerId, TrashEntry } from '../../types';
import { toHistory, toSession, toTrash } from '../convert';
import { groupRefs, putHistory, run, tracked, type GroupTarget } from './core';

export function saveConfig(config: AppConfig, target?: GroupTarget) {
  const { configRef } = groupRefs(target);
  run(setDoc(configRef, config, { merge: true }), 'Saving settings');
}

export async function listAdmins(target?: GroupTarget): Promise<string[]> {
  const { admins } = groupRefs(target);
  const snap = await getDocs(admins);
  return snap.docs.map((d) => d.id).sort();
}

export async function addAdmin(email: string, target?: GroupTarget) {
  const { admins } = groupRefs(target);
  await tracked(setDoc(doc(admins, email.trim().toLowerCase()), { addedAt: Date.now() }));
}

export async function removeAdmin(email: string, target?: GroupTarget) {
  const { admins } = groupRefs(target);
  await tracked(deleteDoc(doc(admins, email)));
}

/** Recompute meta/history from every completed session (repairs the all-time stats cache). */
export async function rebuildHistory(target?: GroupTarget): Promise<number> {
  const { sessions: sessionsCol, historyRef } = groupRefs(target);
  const snap = await getDocs(query(sessionsCol, where('status', '==', 'completed')));
  const sessions = Object.fromEntries(snap.docs.map((d) => [d.id, toHistory(toSession(d.id, d.data()))]));
  await tracked(setDoc(historyRef, { sessions }));
  return snap.size;
}

// ---------------------------------------------------------------- recently deleted

/** How long deleted sessions and tournaments can be restored. */
export const TRASH_DAYS = 30;

/** Recently deleted, newest first. Anything older than TRASH_DAYS is removed for good on the way. */
export async function listTrash(target?: GroupTarget): Promise<TrashEntry[]> {
  const { trash } = groupRefs(target);
  const snap = await getDocs(trash);
  const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
  const all = snap.docs.map((d) => toTrash(d.id, d.data()));
  for (const e of all) if (e.deletedAt < cutoff) run(deleteDoc(doc(trash, e.id)), 'Clearing old deleted items');
  return all.filter((e) => e.deletedAt >= cutoff).sort((a, b) => b.deletedAt - a.deletedAt);
}

/** Put a deleted session or tournament back exactly as it was (a finished session rejoins the stats). */
export async function restoreFromTrash(e: TrashEntry, target?: GroupTarget) {
  const { sessions, tournaments, trash, historyRef } = groupRefs(target);
  const batch = writeBatch(db);
  if (e.kind === 'session') {
    batch.set(doc(sessions, e.id), e.data);
    const s = toSession(e.id, e.data);
    if (s.status === 'completed') putHistory(batch, s, historyRef);
  } else {
    batch.set(doc(tournaments, e.id), e.data);
  }
  batch.delete(doc(trash, e.id));
  await tracked(batch.commit());
}

export async function deleteForever(id: string, target?: GroupTarget) {
  const { trash } = groupRefs(target);
  await tracked(deleteDoc(doc(trash, id)));
}

// ---------------------------------------------------------------- "This is me" requests

/** Ask an admin to link the signed-in Google account to this player profile. */
export async function requestLink(email: string, playerId: PlayerId, name: string, target?: GroupTarget) {
  const { claims } = groupRefs(target);
  await tracked(setDoc(doc(claims, email.toLowerCase()), { playerId, name: name.trim().slice(0, 60), at: Date.now() }));
}

export async function cancelLinkRequest(email: string, target?: GroupTarget) {
  const { claims } = groupRefs(target);
  await tracked(deleteDoc(doc(claims, email.toLowerCase())));
}

/** Link the account to the player it asked for (replacing that player's older link, if any). */
export async function approveClaim(claim: LinkClaim, previous: string | null, target?: GroupTarget) {
  const { links, claims } = groupRefs(target);
  const batch = writeBatch(db);
  if (previous && previous !== claim.email) batch.delete(doc(links, previous));
  batch.set(doc(links, claim.email), { playerId: claim.playerId, addedAt: Date.now() });
  batch.delete(doc(claims, claim.email));
  await tracked(batch.commit());
}

export function declineClaim(email: string, target?: GroupTarget) {
  const { claims } = groupRefs(target);
  run(deleteDoc(doc(claims, email)), 'Declining the request');
}
