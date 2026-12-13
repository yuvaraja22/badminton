import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider, usingEmulators } from '../firebase';
import { toast } from '../toast';
import { UserAuthContext, type UserAuthValue } from './context';

/** App-wide Google auth state and super-admin check (shared across all groups and /groups). */
export function UserAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [superFor, setSuperFor] = useState<{ email: string; isSuper: boolean } | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        setAuthLoading(false);
      }),
    [],
  );

  const email = user?.email?.toLowerCase() ?? null;
  useEffect(() => {
    if (!email) return;
    return onSnapshot(
      doc(db, 'superAdmins', email),
      (snap) => setSuperFor({ email, isSuper: snap.exists() }),
      () => setSuperFor({ email, isSuper: false }),
    );
  }, [email]);

  const value = useMemo<UserAuthValue>(() => {
    const superKnown = !email || superFor?.email === email;
    return {
      user,
      isSuperAdmin: Boolean(email && superFor?.email === email && superFor.isSuper),
      loading: authLoading || !superKnown,
      signIn: async (emulatorEmail?: string) => {
        if (usingEmulators && emulatorEmail) {
          // Local testing only: the Auth emulator accepts an unsigned Google identity.
          const identity = { sub: `emu-${emulatorEmail}`, email: emulatorEmail, email_verified: true, name: emulatorEmail.split('@')[0] };
          await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(identity)));
          return;
        }
        try {
          await signInWithPopup(auth, googleProvider);
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
            await signInWithRedirect(auth, googleProvider);
          } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
            toast(`Sign-in failed: ${(e as Error).message}`, 'error');
          }
        }
      },
      signOut: () => fbSignOut(auth),
    };
  }, [user, email, superFor, authLoading]);

  return <UserAuthContext.Provider value={value}>{children}</UserAuthContext.Provider>;
}
