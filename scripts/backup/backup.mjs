// Saves every group's collections as its own JSON file in out/, in the same format as
// Admin → Download backup, so each group can be restored directly from its own Admin page.
// Also saves the /groups registry and /superAdmins list in out/badminton-meta-YYYY-MM-DD.json.
//
// Needs a service account key with read access, as JSON, in FIREBASE_SERVICE_ACCOUNT (or a key file
// path in GOOGLE_APPLICATION_CREDENTIALS). See the README, "Nightly backups".
import { mkdirSync, writeFileSync } from 'node:fs';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const key = process.env.FIREBASE_SERVICE_ACCOUNT;
initializeApp({ credential: key ? cert(JSON.parse(key)) : applicationDefault() });
const db = getFirestore();

const DEFAULT_GROUP_SLUG = 'bangalore';
const DEFAULT_GROUP_NAME = 'Bangalore';
const COLLECTIONS = ['players', 'sessions', 'events', 'tournaments', 'meta', 'admins', 'links', 'claims', 'trash'];

const exportedAt = new Date().toISOString();
const day = exportedAt.slice(0, 10);
mkdirSync('out', { recursive: true });

async function exportGroup(slug, name, rootRef) {
  const collections = {};
  for (const colName of COLLECTIONS) {
    const snap = await rootRef.collection(colName).get();
    collections[colName] = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  }
  const file = `out/badminton-backup-${slug}-${day}.json`;
  writeFileSync(
    file,
    JSON.stringify({ app: 'badminton-stats', version: 2, exportedAt, group: { slug, name }, collections }, null, 2),
  );
  console.log(`Saved ${file}: ${COLLECTIONS.map((c) => `${Object.keys(collections[c]).length} ${c}`).join(', ')}`);
}

// Load group registry and super-admins.
const groupsSnap = await db.collection('groups').get();
const superAdminsSnap = await db.collection('superAdmins').get();
const registered = Object.fromEntries(groupsSnap.docs.map((d) => [d.id, d.data()]));

// 1. Default root group (Bangalore).
const rootMeta = registered[DEFAULT_GROUP_SLUG];
const rootName = typeof rootMeta?.name === 'string' && rootMeta.name.trim() ? rootMeta.name.trim() : DEFAULT_GROUP_NAME;
await exportGroup(DEFAULT_GROUP_SLUG, rootName, db);

// 2. Every subcollection group under /groups/{slug}.
for (const d of groupsSnap.docs) {
  const data = d.data();
  if (d.id === DEFAULT_GROUP_SLUG || data.storage === 'root') continue;
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : d.id;
  await exportGroup(d.id, name, d.ref);
}

// 3. Global registry & app-owner metadata.
const metaFile = `out/badminton-meta-${day}.json`;
writeFileSync(
  metaFile,
  JSON.stringify(
    {
      app: 'badminton-stats',
      version: 2,
      exportedAt,
      groups: registered,
      superAdmins: Object.fromEntries(superAdminsSnap.docs.map((d) => [d.id, d.data()])),
    },
    null,
    2,
  ),
);
console.log(`Saved ${metaFile}: ${groupsSnap.size} groups, ${superAdminsSnap.size} superAdmins`);
