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

type ActiveRequest = { stop: () => void; dispose: () => void };

function streamFailureMessage(errorMessage: string, ui: ShellUi): string {
  if (errorMessage.startsWith(GUARD_ABORT_PREFIX)) return ui.answerWithheld;
  return errorMessage.startsWith(REFUSAL_PREFIX)
    ? errorMessage.slice(REFUSAL_PREFIX.length)
    : errorMessage;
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

type Screen = {
  setBusy: (busy: boolean) => void;
  setStreamingText: (text: string | null) => void;
  activeRequest: RefObject<ActiveRequest | null>;
};

type Turn = {
  id: number;
  command: string;
  text: string;
  loggedId: string | null;
  done: boolean;
  keepAlive: () => void;
  paint: () => void;
  finish: (message?: string, error?: boolean, detail?: FailureDetail) => void;
};

type Outcome = { message: string | undefined; error: boolean; detail: FailureDetail };

function createTurnClocks(expire: () => void, render: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | null = null;
  return {
    keepAlive: () => {
      clearTimeout(timer);
      timer = setTimeout(expire, SHELL_LIMITS.requestTimeoutMs);
    },
    paint: () => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        render();
      });
    },
    stop: () => {
      clearTimeout(timer);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    },
  };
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
  screen.setStreamingText(null);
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
  const clocks = createTurnClocks(
    () => {
      const seconds = String(SHELL_LIMITS.requestTimeoutMs / MS_PER_SECOND);
      interrupt(fillShellState(states.timeoutBody, { seconds }), true, {
        prefix: `${states.stderrCommand} ${states.timeoutName}`,
        retry: command,
      });
    },
    () => {
      if (!turn.done && !request.aborted) screen.setStreamingText(turn.text);
    },
  );
  const turn: Turn = {
    id: options.nextId(),
    command,
    text: '',
    loggedId: null,
    done: false,
    keepAlive: clocks.keepAlive,
    paint: clocks.paint,
    finish: (message, error, detail) => {
      if (turn.done) return;
      turn.done = true;
      clocks.stop();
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
      clocks.stop();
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

async function readAnswer(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options: AskStreamOptions,
  turn: Turn,
) {
  const { ui } = options;
  const decoder = createStreamDecoder();
  let accumulated = '';
  let started = false;
  while (!turn.done) {
    const { done, value } = await reader.read();
    if (turn.done) return;
    turn.keepAlive();
    accumulated += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const parsed = parseStreamChunk(accumulated);
    turn.text = parsed.displayText;
    if (done) {
      const failure = parsed.ok ? undefined : streamFailureMessage(parsed.errorMessage, ui);
      turn.finish(failure, !parsed.ok);
    } else if (parsed.displayText) {
      if (!started) {
        started = true;
        options.dispatch({ type: TranscriptAction.Remove, id: turn.id });
        options.announce(ui.started);
      }
      turn.paint();
    }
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
  try {
    const response = await request.send();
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
    if (reader) await readAnswer(reader, options, turn);
    else turn.finish(ui.bodyUnavailable, true);
  } catch {
    turn.finish(navigator.onLine ? ui.networkError : ui.offline, true);
  } finally {
    reader?.releaseLock();
  }
}

export function useAskStream(options: AskStreamOptions) {
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const activeRequest = useRef<ActiveRequest | null>(null);

  useEffect(
    () => () => {
      activeRequest.current?.dispose();
      activeRequest.current = null;
    },
    [],
  );

  return {
    busy,
    streamingText,
    start: (question: string, command: string) =>
      runTurn(options, { setBusy, setStreamingText, activeRequest }, question, command),
    stop: () => activeRequest.current?.stop(),
    isActive: () => activeRequest.current !== null,
  };
}
