import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, type ShellUi } from '@/content/shell-ui';
import { FORGET_OUTCOME, type ForgetResult } from '@/features/ask/ui/forget-request.client';
import { FALLBACK_WAIT_SECONDS } from './receipt-view';
import { formatRemaining } from './transcript';

export function describeForget(result: ForgetResult, ui: ShellUi, states: ShellStates): string {
  switch (result.outcome) {
    case FORGET_OUTCOME.Deleted:
      return ui.forgetDeleted;
    case FORGET_OUTCOME.RateLimited:
      return fillShellState(ui.forgetRateLimited, {
        left: formatRemaining(result.retryAfter ?? FALLBACK_WAIT_SECONDS, states),
      });
    case FORGET_OUTCOME.Unavailable:
      return ui.forgetUnavailable;
    case FORGET_OUTCOME.Offline:
      return ui.forgetOffline;
    case FORGET_OUTCOME.TimedOut:
      return ui.forgetTimedOut;
    case FORGET_OUTCOME.Failed:
      return ui.forgetFailed;
    default: {
      result satisfies never;
      return ui.forgetFailed;
    }
  }
}
