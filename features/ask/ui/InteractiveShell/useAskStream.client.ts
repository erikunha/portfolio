'use client';

import { type Dispatch, type RefObject, useEffect, useRef, useState } from 'react';
import {
  fillShellState,
  SHELL_LIMITS,
  ShellLineKind,
  type ShellUi,
  shellStates,
} from '@/content/shell-ui';
import type { SiteLocale } from '@/content/site-locale';
import {
  conversationIdForAsk,
  recordConversationRequest,
} from '@/features/ask/ui/conversation.client';
import {
  createStreamDecoder,
  GUARD_ABORT_PREFIX,
  parseStreamChunk,
  REFUSAL_PREFIX,
  RETRY_AFTER_HEADER,
} from '@/lib/http/stream-protocol';
import { addRef } from '@/lib/state/request-refs.client';
import { MS_PER_SECOND } from '@/lib/time/time';
import { type AskRequest, createAskRequest } from './ask-request';
import { type FailureDetail, failureForResponse, settledLines } from './settled-lines';
import { TranscriptAction } from './transcript';
import { createTypedAnswer, type TypedAnswer } from './typed-answer';

type ActiveRequest = { stop: () => void; dispose: () => void };

function streamFailureMessage(errorMessage: string, ui: ShellUi): string {
  if (errorMessage.startsWith(GUARD_ABORT_PREFIX)) return ui.answerWithheld;
  return errorMessage.startsWith(REFUSAL_PREFIX)
    ? errorMessage.slice(REFUSAL_PREFIX.length)
    : errorMessage;
}

const connectionMessage = (ui: ShellUi) => (navigator.onLine ? ui.networkError : ui.offline);

function failTurn(turn: Turn, ui: ShellUi, response: Response | undefined, error: unknown) {
  if (!response) {
    turn.finish(connectionMessage(ui), true);
    return;
  }
  globalThis.reportError?.(error);
  turn.finish(ui.serverError, true);
}

type AskStreamOptions = {
  locale: SiteLocale;
  ui: ShellUi;
  nextId: () => number;
  announce: (text: string) => void;
  dispatch: Dispatch<TranscriptAction>;
  restoreInput: (command: string) => void;
  onSettled: () => void;
};

const LIVE_LINE = Number.POSITIVE_INFINITY;

type Screen = {
  setBusy: (busy: boolean) => void;
  setTypedFrom: (lineId: number | null) => void;
  answer: TypedAnswer;
  activeRequest: RefObject<ActiveRequest | null>;
};

type Turn = {
  id: number;
  command: string;
  text: string;
  loggedId: string | null;
  started: boolean;
  done: boolean;
  keepAlive: () => void;
  finish: (message?: string, error?: boolean, detail?: FailureDetail) => void;
};

type Outcome = { message: string | undefined; error: boolean; detail: FailureDetail };

function createWatchdog(expire: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    keepAlive: () => {
      clearTimeout(timer);
      timer = setTimeout(expire, SHELL_LIMITS.requestTimeoutMs);
    },
    stop: () => clearTimeout(timer),
  };
}

function showWholeAnswer({ answer, setTypedFrom }: Screen) {
  answer.reset();
  setTypedFrom(null);
}

function finishTyping(screen: Screen, lineId: number | undefined) {
  if (lineId === undefined || !screen.answer.isBehind()) {
    showWholeAnswer(screen);
    return;
  }
  screen.setTypedFrom(lineId);
  screen.answer.whenCaughtUp(() => showWholeAnswer(screen));
}

function publishTurn(options: AskStreamOptions, screen: Screen, turn: Turn, outcome: Outcome) {
  const { ui, nextId } = options;
  const { message, error, detail } = outcome;
  const logged = turn.loggedId !== null;
  screen.activeRequest.current = null;
  const lines = settledLines({
    text: turn.text,
    message,
    error,
    detail,
    requestId: turn.loggedId,
    logged,
    ui,
    nextId,
  });
  options.dispatch({
    type: TranscriptAction.Settle,
    loadingId: turn.id,
    dropReferences: logged,
    lines,
  });
  finishTyping(screen, turn.text && !message ? lines[0]?.id : undefined);
  screen.setBusy(false);
  if (message) options.restoreInput(turn.command);
  options.announce(message ? [detail.prefix, message].filter(Boolean).join(' ') : ui.complete);
  options.onSettled();
}

function openTurn(
  options: AskStreamOptions,
  screen: Screen,
  command: string,
  request: AskRequest,
): Turn {
  const { ui } = options;
  const states = shellStates[options.locale];
  const watchdog = createWatchdog(() => {
    const seconds = String(SHELL_LIMITS.requestTimeoutMs / MS_PER_SECOND);
    interrupt(fillShellState(states.timeoutBody, { seconds }), true, {
      prefix: `${states.stderrCommand} ${states.timeoutName}`,
      retry: command,
    });
  });
  const turn: Turn = {
    id: options.nextId(),
    command,
    text: '',
    loggedId: null,
    started: false,
    done: false,
    keepAlive: watchdog.keepAlive,
    finish: (message, error, detail) => {
      if (turn.done) return;
      turn.done = true;
      watchdog.stop();
      publishTurn(options, screen, turn, { message, error: !!error, detail: detail ?? {} });
    },
  };
  function interrupt(message: string, error?: boolean, detail?: FailureDetail) {
    turn.finish(message, error, detail);
    request.abort();
  }
  screen.setBusy(true);
  options.dispatch({
    type: TranscriptAction.Append,
    lines: [{ id: turn.id, kind: ShellLineKind.Loading, text: '' }],
  });
  options.announce(ui.thinking);
  screen.activeRequest.current = {
    stop: () => interrupt(turn.text ? ui.stoppedPartial : ui.stoppedBefore),
    dispose: () => {
      turn.done = true;
      watchdog.stop();
      request.abort();
    },
  };
  turn.keepAlive();
  return turn;
}

function recordRequest(response: Response, header: string, conversationId: string): string | null {
  const requestId = response.headers.get(header);
  if (requestId) addRef(requestId);
  if (!requestId || !response.ok) return null;
  recordConversationRequest(conversationId, requestId);
  return requestId;
}

async function finishRejected(response: Response, options: AskStreamOptions, turn: Turn) {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  const failure = failureForResponse({
    status: response.status,
    errorDetail: typeof data?.error === 'string' ? data.error : '',
    retryAfterHeader: response.headers.get(RETRY_AFTER_HEADER),
    states: shellStates[options.locale],
    ui: options.ui,
  });
  turn.finish(failure.message, true, failure.detail);
}

function showProgress(options: AskStreamOptions, screen: Screen, turn: Turn) {
  if (!turn.text) return;
  if (!turn.started) {
    turn.started = true;
    options.dispatch({ type: TranscriptAction.Remove, id: turn.id });
    options.announce(options.ui.started);
    screen.setTypedFrom(LIVE_LINE);
  }
  screen.answer.receive(turn.text);
}

async function readAnswer(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options: AskStreamOptions,
  screen: Screen,
  turn: Turn,
) {
  const decoder = createStreamDecoder();
  let accumulated = '';
  while (!turn.done) {
    const { done, value } = await reader.read().catch(() => {
      turn.finish(connectionMessage(options.ui), true);
      return { done: true as const, value: undefined };
    });
    if (turn.done) return;
    turn.keepAlive();
    accumulated += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const parsed = parseStreamChunk(accumulated);
    turn.text = parsed.displayText;
    if (!done) {
      showProgress(options, screen, turn);
      continue;
    }
    if (turn.started) screen.answer.receive(turn.text);
    const failure = parsed.ok ? undefined : streamFailureMessage(parsed.errorMessage, options.ui);
    turn.finish(failure, !parsed.ok);
  }
}

async function runTurn(
  options: AskStreamOptions,
  screen: Screen,
  question: string,
  command: string,
) {
  const { ui, locale } = options;
  const conversationId = conversationIdForAsk();
  const request = createAskRequest({ question, locale, conversationId });
  const turn = openTurn(options, screen, command, request);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let response: Response | undefined;
  try {
    response = await request.send();
    if (turn.done || request.aborted) {
      response.body?.cancel().catch(() => undefined);
      return;
    }
    turn.loggedId = recordRequest(response, ui.requestIdHeader, conversationId);
    if (!response.ok) {
      await finishRejected(response, options, turn);
      return;
    }
    reader = request.openReader(response);
    if (reader) await readAnswer(reader, options, screen, turn);
    else turn.finish(ui.bodyUnavailable, true);
  } catch (error) {
    failTurn(turn, ui, response, error);
  } finally {
    reader?.releaseLock();
  }
}

export function useAskStream(options: AskStreamOptions) {
  const [busy, setBusy] = useState(false);
  const [typedFrom, setTypedFrom] = useState<number | null>(null);
  const [answer] = useState(createTypedAnswer);
  const activeRequest = useRef<ActiveRequest | null>(null);

  const screen: Screen = { setBusy, setTypedFrom, answer, activeRequest };

  useEffect(
    () => () => {
      activeRequest.current?.dispose();
      activeRequest.current = null;
      answer.reset();
    },
    [answer],
  );

  return {
    busy,
    typedFrom,
    answer,
    start: (question: string, command: string) => runTurn(options, screen, question, command),
    stop: () => activeRequest.current?.stop(),
    showWholeAnswer: () => showWholeAnswer(screen),
    isActive: () => activeRequest.current !== null,
  };
}
