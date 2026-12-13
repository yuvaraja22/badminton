import { useState } from 'react';
import { Camera } from 'lucide-react';
import { useAuth, useGroup } from '../../lib/data/context';
import { updatePlayer } from '../../lib/data/mutations';
import { toast } from '../../lib/toast';
import type { Player } from '../../lib/types';
import { Avatar } from '../ui/Avatar';
import { Dialog } from '../ui/Dialog';
import { PhotoCropper } from './PhotoCropper';

/** A player's photo. Admins (and the player themselves, once linked) tap it to pick a new one. */
export function PhotoButton({ player, size = 64, className }: { player: Player; size?: number; className?: string }) {
  const { isAdmin, playerId } = useAuth();
  const { archived } = useGroup();
  const [src, setSrc] = useState<string | null>(null);
  if (archived || (!isAdmin && playerId !== player.id)) return <Avatar name={player.name} photo={player.photo} size={size} className={className} />;

  const close = () => {
    if (src) URL.revokeObjectURL(src);
    setSrc(null);
  };

  return (
    <>
      <label className="relative shrink-0 cursor-pointer" title={`Change ${player.name}'s photo`}>
        <Avatar name={player.name} photo={player.photo} size={size} className={className} />
        <span className="absolute -right-0.5 -bottom-0.5 inline-flex size-7 items-center justify-center rounded-full bg-volt text-volt-ink ring-2 ring-surface">
          <Camera size={13} aria-hidden />
        </span>
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={`Change ${player.name}'s photo`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) setSrc(URL.createObjectURL(file));
          }}
        />
      </label>
      <Dialog open={src !== null} onClose={close} title={`${player.name}'s photo`}>
        {src && (
          <PhotoCropper
            src={src}
            onCancel={close}
            onDone={(photo) => {
              updatePlayer(player.id, { photo });
              toast(`Updated ${player.name}'s photo`, 'success');
              close();
            }}
          />
        )}
      </Dialog>
    </>
  );
}
