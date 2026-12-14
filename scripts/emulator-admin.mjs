// Make an email an admin (and app owner by default) in the LOCAL Firestore emulator (never touches your real project).
// Usage:
//   npm run emulator:admin -- someone@example.com            (adds to Bangalore admins AND superAdmins)
//   npm run emulator:admin -- friend@example.com chennai     (adds to /groups/chennai/admins only)
const email = (process.argv[2] ?? 'admin@example.com').trim().toLowerCase();
const groupSlug = process.argv[3]?.trim().toLowerCase();
const base = 'http://127.0.0.1:8080/v1/projects/demo-badminton/databases/(default)/documents';

async function putDoc(path) {
  const res = await fetch(`${base}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { addedAt: { integerValue: String(Date.now()) } } }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
}

try {
  if (groupSlug && groupSlug !== 'bangalore') {
    await putDoc(`groups/${encodeURIComponent(groupSlug)}/admins/${encodeURIComponent(email)}`);
    console.log(`${email} is now an admin for /${groupSlug} in the emulator.`);
  } else {
    await putDoc(`admins/${encodeURIComponent(email)}`);
    await putDoc(`superAdmins/${encodeURIComponent(email)}`);
    console.log(`${email} is now an admin for /bangalore and an app owner (superAdmin) in the emulator.`);
  }
} catch (e) {
  console.error(`Couldn't reach the Firestore emulator. Is "npm run emulators" running?\n${e.message}`);
  process.exit(1);
}
