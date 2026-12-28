import { serverErrorCore } from '@/content/server-error-core';
import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, SHELL_LIMITS, type ShellUi } from '@/content/shell-ui';
import type { SiteLocale } from '@/content/site-locale';
import { HTTP_INTERNAL_SERVER_ERROR } from '@/lib/http/http-status';
import { GUARD_ABORT_PREFIX, REFUSAL_PREFIX } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND } from '@/lib/time/time';
import { type FailureDetail, failureForResponse } from './settled-lines';

export type TurnView =
  | { phase: 'idle' }
  | { phase: 'waiting' }
  | { phase: 'streaming'; from: number }
  | { phase: 'typing'; from: number };

export type TurnEnding =
  | { type: 'end' }
  | { type: 'serverError'; message: string }
  | { type: 'rejected'; status: number; detail: string; retryAfterHeader: string | null }
  | { type: 'noBody' }
  | { type: 'network'; online: boolean }
  | { type: 'timeout' }
  | { type: 'stop' }
  | { type: 'defect' };

export type TurnOutcome = { message: string | undefined; error: boolean; detail: FailureDetail };

function failed(message: string, detail: FailureDetail = {}): TurnOutcome {
  return { message, error: true, detail };
}

function nothingReceived(command: string, ui: ShellUi): TurnOutcome {
  return failed(ui.bodyUnavailable, { retry: command, hint: true });
}

function serverFailure(
  message: string,
  turn: { command: string; text: string },
  ui: ShellUi,
): TurnOutcome {
  if (message.startsWith(GUARD_ABORT_PREFIX)) return failed(ui.answerWithheld);
  if (message.startsWith(REFUSAL_PREFIX)) return failed(message.slice(REFUSAL_PREFIX.length));
  return turn.text ? failed(message, { retry: turn.command }) : nothingReceived(turn.command, ui);
}

export function outcomeOf(
  ending: TurnEnding,
  turn: { command: string; text: string },
  copy: { locale: SiteLocale; ui: ShellUi; states: ShellStates },
): TurnOutcome {
  const { ui, states } = copy;
  switch (ending.type) {
    case 'end':
      return { message: undefined, error: false, detail: {} };
    case 'serverError':
      return serverFailure(ending.message, turn, ui);
    case 'rejected': {
      const { message, detail } = failureForResponse({
        status: ending.status,
        errorDetail: ending.detail,
        retryAfterHeader: ending.retryAfterHeader,
        states,
        ui,
      });
      return ending.status === HTTP_INTERNAL_SERVER_ERROR && ending.detail
        ? failed(ui.bodyUnavailable, { ...detail, retry: turn.command })
        : failed(message, detail);
    }
    case 'noBody':
      return nothingReceived(turn.command, ui);
    case 'network':
      return failed(ending.online ? ui.networkError : ui.offline);
    case 'timeout': {
      const seconds = String(SHELL_LIMITS.requestTimeoutMs / MS_PER_SECOND);
      const quiet = fillShellState(states.timeoutBody, { seconds });
      return failed(turn.text ? `${quiet} ${states.incomplete}` : quiet, {
        prefix: `${states.stderrCommand} ${states.timeoutName}`,
        retry: turn.command,
      });
    }
    case 'stop':
      return {
        message: turn.text ? ui.stoppedPartial : ui.stoppedBefore,
        error: false,
        detail: {},
      };
    case 'defect':
      return failed(serverErrorCore[copy.locale].message);
  }
}
