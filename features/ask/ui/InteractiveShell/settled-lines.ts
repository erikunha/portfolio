import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, ShellLineKind, type ShellUi } from '@/content/shell-ui';
import {
  HTTP_INTERNAL_SERVER_ERROR,
  HTTP_PAYLOAD_TOO_LARGE,
  HTTP_TOO_MANY_REQUESTS,
} from '@/lib/http/http-status';
import { parseRetryAfter } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND } from '@/lib/time/time';
import { FALLBACK_WAIT_SECONDS } from './receipt-view';
import { formatRemaining, type Line } from './transcript';

export type FailureDetail = {
  prefix?: string;
  hint?: boolean;
  retryAfter?: number;
  retry?: string;
};

type SettledInput = {
  text: string;
  message?: string | undefined;
  error: boolean;
  detail: FailureDetail;
  requestId: string | null;
  logged: boolean;
  ui: ShellUi;
  nextId: () => number;
};

function messageLines(message: string, input: SettledInput): Line[] {
  const { detail, nextId } = input;
  if (detail.retryAfter) {
    return [
      {
        id: nextId(),
        kind: ShellLineKind.RateLimit,
        text: message,
        retryAfter: detail.retryAfter,
        retryAt: Date.now() + detail.retryAfter * MS_PER_SECOND,
      },
    ];
  }
  const line: Line = {
    id: nextId(),
    kind: input.error ? ShellLineKind.Error : ShellLineKind.Info,
    text: input.error && !detail.prefix ? `${input.ui.errorPrefix} ${message}` : message,
    ...(detail.prefix ? { prefix: detail.prefix } : {}),
    ...(detail.retry ? { retry: detail.retry } : {}),
  };
  return detail.hint ? [line, { id: nextId(), kind: ShellLineKind.Hint, text: '' }] : [line];
}

export function settledLines(input: SettledInput): Line[] {
  const { text, message, requestId, logged, ui, nextId } = input;
  const lines: Line[] = [];
  if (text) lines.push({ id: nextId(), kind: ShellLineKind.Output, text, ai: true });
  if (message) lines.push(...messageLines(message, input));
  else if (!text) lines.push({ id: nextId(), kind: ShellLineKind.Output, text: ui.empty });
  if (requestId && logged) {
    lines.push({ id: nextId(), kind: ShellLineKind.Reference, text: requestId });
  }
  return lines;
}

type ResponseFailureInput = {
  status: number;
  errorDetail: string;
  retryAfterHeader: string | null;
  states: ShellStates;
  ui: ShellUi;
};

export function failureForResponse({
  status,
  errorDetail,
  retryAfterHeader,
  states,
  ui,
}: ResponseFailureInput): { message: string; detail: FailureDetail } {
  const limited = status === HTTP_TOO_MANY_REQUESTS;
  const retryAfter = limited
    ? (parseRetryAfter(retryAfterHeader) ?? (errorDetail ? null : FALLBACK_WAIT_SECONDS))
    : null;
  if (retryAfter) {
    const left = formatRemaining(retryAfter, states);
    return {
      message: `${fillShellState(states.slowDown, { left })}. ${states.localCommands}`,
      detail: { retryAfter },
    };
  }
  const message =
    errorDetail || (status === HTTP_PAYLOAD_TOO_LARGE ? ui.requestTooLarge : ui.serverError);
  return {
    message: limited ? `${message}. ${ui.localAvailable}` : message,
    detail: {
      prefix: `${states.stderrCommand} ${status}`,
      hint: status >= HTTP_INTERNAL_SERVER_ERROR,
    },
  };
}
