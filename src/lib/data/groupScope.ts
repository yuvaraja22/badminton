import { collection, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { DEFAULT_GROUP_SLUG } from '../groups';
import type { GroupStorage } from '../types';

export interface GroupTarget {
  slug: string;
  storage: GroupStorage;
}

export const ROOT_GROUP_TARGET: GroupTarget = {
  slug: DEFAULT_GROUP_SLUG,
  storage: 'root',
};

let activeTarget: GroupTarget | null = null;

/** Set the currently mounted group target (managed by GroupScope). */
export function setActiveGroupTarget(target: GroupTarget | null) {
  activeTarget = target;
}

/** Current active group target for mutations invoked from group screens. */
export function getActiveGroupTarget(): GroupTarget {
  if (!activeTarget) {
    throw new Error('No active group selected.');
  }
  return activeTarget;
}

/** Root-level global collections (group registry and app-level super-admins). */
export const groupsCol = collection(db, 'groups');
export const superAdminsCol = collection(db, 'superAdmins');

export function groupMetaDoc(slug: string) {
  return doc(db, 'groups', slug);
}

/** Build a collection reference scoped to a group (root for Bangalore, /groups/{slug}/... for others). */
export function groupCollection(target: GroupTarget, name: string) {
  return target.storage === 'root' ? collection(db, name) : collection(db, 'groups', target.slug, name);
}

/** Build a document reference scoped to a group. */
export function groupDoc(target: GroupTarget, colName: string, docId: string) {
  return target.storage === 'root' ? doc(db, colName, docId) : doc(db, 'groups', target.slug, colName, docId);
}

/** All Firestore references for a single group. */
export function groupRefs(target: GroupTarget = getActiveGroupTarget()) {
  return {
    target,
    players: groupCollection(target, 'players'),
    sessions: groupCollection(target, 'sessions'),
    events: groupCollection(target, 'events'),
    tournaments: groupCollection(target, 'tournaments'),
    auctions: groupCollection(target, 'auctions'),
    sealedBids: (auctionId: string) =>
      target.storage === 'root'
        ? collection(db, 'auctions', auctionId, 'sealedBids')
        : collection(db, 'groups', target.slug, 'auctions', auctionId, 'sealedBids'),
    sealedBidDoc: (auctionId: string, bidId: string) =>
      target.storage === 'root'
        ? doc(db, 'auctions', auctionId, 'sealedBids', bidId)
        : doc(db, 'groups', target.slug, 'auctions', auctionId, 'sealedBids', bidId),
    links: groupCollection(target, 'links'),
    claims: groupCollection(target, 'claims'),
    trash: groupCollection(target, 'trash'),
    admins: groupCollection(target, 'admins'),
    historyRef: groupDoc(target, 'meta', 'history'),
    configRef: groupDoc(target, 'meta', 'config'),
  };
}
