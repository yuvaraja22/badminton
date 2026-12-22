import { useState } from 'react';
import { LogIn, Monitor, Moon, Snowflake, Sun } from 'lucide-react';
import { useUserAuth } from '../../lib/data/context';
import { usingEmulators } from '../../lib/firebase';
import { useThemePref } from '../../lib/theme';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Field';
import { Menu } from '../ui/Menu';

export function EmulatorSignIn({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signIn } = useUserAuth();
  const [email, setEmail] = useState('admin@example.com');
  return (
    <Dialog open={open} onClose={onClose} title="Sign in (local emulator)">
      <div className="space-y-3">
        <p className="text-sm text-muted">
          Local testing only: sign in as any email. Admins are the emails listed in this group's admins collection (or superAdmins).
        </p>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Test email" />
        <Button
          block
          onClick={async () => {
            await signIn(email.trim().toLowerCase());
            onClose();
          }}
        >
          Sign in
        </Button>
      </div>
    </Dialog>
  );
}

/** Light / Dark / Snow / follow the phone. Remembered on this device. */
export function ThemeMenu() {
  const [pref, setPref] = useThemePref();
  const Icon = pref === 'light' ? Sun : pref === 'dark' ? Moon : pref === 'snow' ? Snowflake : Monitor;
  return (
    <Menu
      label="Theme"
      trigger={<Icon size={19} />}
      items={[
        { label: 'Snow', icon: <Snowflake size={16} />, checked: pref === 'snow', onClick: () => setPref('snow') },
        { label: 'Match device', icon: <Monitor size={16} />, checked: pref === 'system', onClick: () => setPref('system') },
        { label: 'Light', icon: <Sun size={16} />, checked: pref === 'light', onClick: () => setPref('light') },
        { label: 'Dark', icon: <Moon size={16} />, checked: pref === 'dark', onClick: () => setPref('dark') },
      ]}
    />
  );
}

export function SignInButton() {
  const { signIn } = useUserAuth();
  const [busy, setBusy] = useState(false);
  const [emulatorOpen, setEmulatorOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (usingEmulators) return setEmulatorOpen(true);
          setBusy(true);
          await signIn();
          setBusy(false);
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-ink hover:bg-surface-2"
      >
        <LogIn size={16} className="hidden min-[400px]:block" /> Sign in
      </button>
      {usingEmulators && <EmulatorSignIn open={emulatorOpen} onClose={() => setEmulatorOpen(false)} />}
    </>
  );
}
