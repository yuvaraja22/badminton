import { deleteDoc, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { DEFAULT_GROUP_NAME, DEFAULT_GROUP_SLUG, MAX_GROUP_NAME, validateGroupSlug } from '../../groups';
import type { GroupMeta } from '../../types';
import { groupCollection, groupMetaDoc, superAdminsCol, type GroupTarget } from '../groupScope';
import { groupRefs, tracked } from './core';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Create a new isolated subcollection group (e.g. /chennai) with initial settings,
 * an empty stats history doc, and initial group admins in one atomic batch.
 */
export async function createGroup(input: {
  name: string;
  slug: string;
  pointsToWin: number;
  adminEmails: string[];
}): Promise<GroupMeta> {
  const slug = input.slug.trim().toLowerCase();
  const slugErr = validateGroupSlug(slug);
  if (slugErr) throw new Error(slugErr);
  if (slug === DEFAULT_GROUP_SLUG) throw new Error(`"${DEFAULT_GROUP_SLUG}" is already the default group.`);

  const name = input.name.trim();
  if (!name) throw new Error('Enter a group name.');
  if (name.length > MAX_GROUP_NAME) throw new Error(`Group name must be ${MAX_GROUP_NAME} characters or fewer.`);

  const admins = [...new Set(input.adminEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (const email of admins) {
    if (!EMAIL_RE.test(email)) throw new Error(`"${email}" doesn't look like a valid email address.`);
  }

  const metaRef = groupMetaDoc(slug);
  const existing = await getDoc(metaRef);
  if (existing.exists()) throw new Error(`A group with URL "/${slug}" already exists.`);

  const now = Date.now();
  const createdBy = auth.currentUser?.email?.toLowerCase() ?? undefined;
  const meta: Omit<GroupMeta, 'slug'> = {
    name,
    storage: 'subcollection',
    archived: false,
    createdAt: now,
    ...(createdBy ? { createdBy } : {}),
  };

  const target: GroupTarget = { slug, storage: 'subcollection' };
  const refs = groupRefs(target);
  const batch = writeBatch(db);
  batch.set(metaRef, meta);
  batch.set(refs.configRef, { groupName: name, pointsToWin: input.pointsToWin });
  batch.set(refs.historyRef, { sessions: {} });
  for (const email of admins) {
    batch.set(doc(refs.admins, email), { addedAt: now });
  }
  await tracked(batch.commit());
  return { slug, ...meta };
}

/** Rename or archive/unarchive a group (creates /groups/bangalore lazily if Bangalore has no doc yet). */
export async function updateGroupMeta(
  group: Pick<GroupMeta, 'slug' | 'name' | 'storage' | 'archived' | 'createdAt' | 'createdBy'>,
  patch: Partial<Pick<GroupMeta, 'name' | 'archived'>>,
): Promise<void> {
  const ref = groupMetaDoc(group.slug);
  const nextName = patch.name !== undefined ? patch.name.trim() : group.name;
  if (!nextName) throw new Error('Enter a group name.');
  if (nextName.length > MAX_GROUP_NAME) throw new Error(`Group name must be ${MAX_GROUP_NAME} characters or fewer.`);
  const nextArchived = patch.archived !== undefined ? patch.archived : group.archived;

  const snap = await getDoc(ref);
  if (!snap.exists()) {
    // Only happens for the built-in root group (Bangalore) before its registry doc exists.
    const createdBy = auth.currentUser?.email?.toLowerCase() ?? undefined;
    await tracked(
      setDoc(ref, {
        name: nextName || DEFAULT_GROUP_NAME,
        storage: group.storage,
        archived: nextArchived,
        createdAt: group.createdAt || Date.now(),
        ...(createdBy ? { createdBy } : {}),
      }),
    );
    return;
  }
  await tracked(updateDoc(ref, { name: nextName, archived: nextArchived }));
}

const CONTENT_COLLECTIONS = ['players', 'sessions', 'tournaments', 'events', 'auctions'] as const;
export type GroupContentCheck = Record<(typeof CONTENT_COLLECTIONS)[number], boolean>;

/** Fast check (at most 5 1-doc queries) to confirm a group has no players, sessions, tournaments, plans, or auctions. */
export async function checkGroupEmpty(target: GroupTarget): Promise<{ empty: boolean; has: GroupContentCheck }> {
  const has: GroupContentCheck = { players: false, sessions: false, tournaments: false, events: false, auctions: false };
  await Promise.all(
    CONTENT_COLLECTIONS.map(async (col) => {
      const snap = await getDocs(query(groupCollection(target, col), limit(1)));
      has[col] = !snap.empty;
    }),
  );
  const empty = Object.values(has).every((v) => !v);
  return { empty, has };
}

/** Permanently delete an empty subcollection group and its housekeeping docs (admins, meta, links, claims, trash). */
export async function deleteEmptyGroup(group: Pick<GroupMeta, 'slug' | 'storage'>): Promise<void> {
  if (group.storage === 'root' || group.slug === DEFAULT_GROUP_SLUG) {
    throw new Error('The default root group cannot be deleted.');
  }
  const target: GroupTarget = { slug: group.slug, storage: 'subcollection' };
  const check = await checkGroupEmpty(target);
  if (!check.empty) {
    const nonEmpty = Object.entries(check.has)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .join(', ');
    throw new Error(`This group still has data (${nonEmpty}). Archive it instead to keep its history safe.`);
  }

  // Delete housekeeping subcollections in chunks, then delete the /groups/{slug} registry doc.
  const housekeeping = ['meta', 'admins', 'links', 'claims', 'trash'] as const;
  const toDelete = [];
  for (const col of housekeeping) {
    const snap = await getDocs(groupCollection(target, col));
    for (const d of snap.docs) toDelete.push(d.ref);
  }
  const CHUNK = 400;
  for (let i = 0; i < toDelete.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const ref of toDelete.slice(i, i + CHUNK)) batch.delete(ref);
    await tracked(batch.commit());
  }
  await tracked(deleteDoc(groupMetaDoc(group.slug)));
}

// ---------------------------------------------------------------- super-admins

export async function listSuperAdmins(): Promise<string[]> {
  const snap = await getDocs(superAdminsCol);
  return snap.docs.map((d) => d.id).sort();
}

export async function addSuperAdmin(email: string): Promise<void> {
  const value = email.trim().toLowerCase();
  if (!EMAIL_RE.test(value)) throw new Error('Enter a valid email address.');
  await tracked(setDoc(doc(superAdminsCol, value), { addedAt: Date.now() }));
}

export async function removeSuperAdmin(email: string): Promise<void> {
  await tracked(deleteDoc(doc(superAdminsCol, email.trim().toLowerCase())));
}
