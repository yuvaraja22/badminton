import { Play, RotateCcw } from 'lucide-react';
import { useData } from '../../lib/data/context';
import { checkStartMatch, courtLabel, liveMatchOnCourt, startConflictMessage } from '../../lib/engine/tournament';
import { matchCode } from '../../lib/format';
import type { Tournament, TournamentMatch } from '../../lib/types';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Card';
import { Dialog } from '../ui/Dialog';

/**
 * Smart Start confirmation dialog: shown when a match's assigned court is busy (or no longer active),
 * offering to move it onto a free court and start (or reopen) right away.
 */
export function StartMatchDialog({
  t,
  match,
  mode = 'start',
  onPick,
  onClose,
}: {
  t: Tournament;
  match: TournamentMatch | null;
  mode?: 'start' | 'reopen';
  onPick: (court: number) => void;
  onClose: () => void;
}) {
  const { nameOf } = useData();
  const check = match ? checkStartMatch(t, match) : null;
  const blocker = match ? liveMatchOnCourt(t, match.court) : null;
  const verb = mode === 'reopen' ? 'Reopen' : 'Start';
  const Icon = mode === 'reopen' ? RotateCcw : Play;

  return (
    <Dialog open={match !== null} onClose={onClose} title={match ? `${verb} ${matchCode(match.order)} on a free court` : ''}>
      {match && check && (
        <div className="space-y-4">
          {!check.ok ? (
            <>
              <Notice tone="warn">{startConflictMessage(t, check, nameOf)}</Notice>
              <Button variant="secondary" block onClick={onClose}>
                Close
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted">
                {blocker
                  ? `${courtLabel(t, match.court)} is busy with ${matchCode(blocker.order)}.`
                  : `${courtLabel(t, match.court)} is no longer an active court.`}{' '}
                {check.freeCourts.length === 1
                  ? `${verb} ${matchCode(match.order)} on ${courtLabel(t, check.freeCourts[0])} instead? This updates its court on the schedule.`
                  : `Pick a free court to ${verb.toLowerCase()} ${matchCode(match.order)} on. This updates its court on the schedule.`}
              </p>
              <div className="space-y-2">
                {check.freeCourts.map((court) => (
                  <Button
                    key={court}
                    block
                    onClick={() => {
                      onPick(court);
                      onClose();
                    }}
                  >
                    <Icon size={16} /> {verb} on {courtLabel(t, court)}
                  </Button>
                ))}
                <Button variant="secondary" block onClick={onClose}>
                  Cancel
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
