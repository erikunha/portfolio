'use client';

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { SHELL_LIMITS, ShellLineKind, type ShellUi, shellStates } from '@/content/shell-ui';
import type { SiteLocale } from '@/content/site-locale';
import {
  conversationIdForAsk,
  recordConversationRequest,
} from '@/features/ask/ui/conversation.client';
import {
  createStreamDecoder,
  parseStreamChunk,
  RETRY_AFTER_HEADER,
} from '@/lib/http/stream-protocol';
import { addRef } from '@/lib/state/request-refs.client';
import { type AskRequest, createAskRequest } from './ask-request';
import { settledLines } from './settled-lines';
import { TranscriptAction } from './transcript';
import { outcomeOf, type TurnEnding, type TurnOutcome, type TurnView } from './turn-outcome';
import { createTypedAnswer, type TypedAnswer } from './typed-answer';

type ActiveRequest = { stop: () => void; dispose: () => void };

const networkEnding = (): TurnEnding => ({ type: 'network', online: navigator.onLine });

function failTurn(turn: Turn, response: Response | undefined, error: unknown) {
  if (!response) {
    turn.finish(networkEnding());
    return;
  }
  globalThis.reportError?.(error);
  turn.finish({ type: 'defect' });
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
const IDLE: TurnView = { phase: 'idle' };

type Screen = {
  setView: Dispatch<SetStateAction<TurnView>>;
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
  finish: (ending: TurnEnding) => void;
};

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

function showWholeAnswer({ answer, setView }: Screen) {
  answer.reset();
  setView((view) => (view.phase === 'typing' ? IDLE : view));
}

function finishTyping(screen: Screen, lineId: number | undefined) {
  if (lineId === undefined || !screen.answer.isBehind()) {
    screen.answer.reset();
    screen.setView(IDLE);
    return;
  }
  screen.setView({ phase: 'typing', from: lineId });
  screen.answer.whenCaughtUp(() => showWholeAnswer(screen));
}

const copyFor = ({ locale, ui }: AskStreamOptions) => ({
  locale,
  ui,
  states: shellStates[locale],
});

const spoken = ({ message, detail }: TurnOutcome) =>
  [detail.prefix, message].filter(Boolean).join(' ');

function settleTurn(options: AskStreamOptions, screen: Screen, turn: Turn, ending: TurnEnding) {
  const { ui, nextId } = options;
  const outcome = outcomeOf(ending, turn, copyFor(options));
  const { message, error, detail } = outcome;
  const logged = turn.loggedId !== null;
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
  if (message) options.restoreInput(turn.command);
  options.announce(message ? spoken(outcome) : ui.complete);
}

function abandonTurn(options: AskStreamOptions, screen: Screen, turn: Turn) {
  const outcome = outcomeOf({ type: 'defect' }, turn, copyFor(options));
  const text = `${options.ui.errorPrefix} ${outcome.message}`;
  options.dispatch({ type: TranscriptAction.Remove, id: turn.id });
  options.dispatch({
    type: TranscriptAction.Append,
    lines: [{ id: options.nextId(), kind: ShellLineKind.Error, text }],
  });
  finishTyping(screen, undefined);
  options.restoreInput(turn.command);
  options.announce(spoken(outcome));
}

function publishTurn(options: AskStreamOptions, screen: Screen, turn: Turn, ending: TurnEnding) {
  screen.activeRequest.current = null;
  try {
    settleTurn(options, screen, turn, ending);
  } catch (error) {
    abandonTurn(options, screen, turn);
    throw error;
  } finally {
    options.onSettled();
  }
}

function openTurn(
  options: AskStreamOptions,
  screen: Screen,
  command: string,
  request: AskRequest,
): Turn {
  const { ui } = options;
  const watchdog = createWatchdog(() => interrupt({ type: 'timeout' }));
  const turn: Turn = {
    id: options.nextId(),
    command,
    text: '',
    loggedId: null,
    started: false,
    done: false,
    keepAlive: watchdog.keepAlive,
    finish: (ending) => {
      if (turn.done) return;
      turn.done = true;
      watchdog.stop();
      publishTurn(options, screen, turn, ending);
    },
  };
  function interrupt(ending: TurnEnding) {
    request.abort();
    turn.finish(ending);
  }
  screen.setView({ phase: 'waiting' });
  options.dispatch({
    type: TranscriptAction.Append,
    lines: [{ id: turn.id, kind: ShellLineKind.Loading, text: '' }],
  });
  options.announce(ui.thinking);
  screen.activeRequest.current = {
    stop: () => interrupt({ type: 'stop' }),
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

async function finishRejected(response: Response, turn: Turn) {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  turn.finish({
    type: 'rejected',
    status: response.status,
    detail: typeof data?.error === 'string' ? data.error : '',
    retryAfterHeader: response.headers.get(RETRY_AFTER_HEADER),
  });
}

function showProgress(options: AskStreamOptions, screen: Screen, turn: Turn) {
  if (!turn.text) return;
  if (!turn.started) {
    turn.started = true;
    options.dispatch({ type: TranscriptAction.Remove, id: turn.id });
    options.announce(options.ui.started);
    screen.setView({ phase: 'streaming', from: LIVE_LINE });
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
      turn.finish(networkEnding());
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
    turn.finish(
      parsed.ok ? { type: 'end' } : { type: 'serverError', message: parsed.errorMessage },
    );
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
      await finishRejected(response, turn);
      return;
    }
    reader = request.openReader(response);
    if (reader) await readAnswer(reader, options, screen, turn);
    else turn.finish({ type: 'noBody' });
  } catch (error) {
    failTurn(turn, response, error);
  } finally {
    reader?.releaseLock();
  }
}

export function useAskStream(options: AskStreamOptions) {
  const [view, setView] = useState<TurnView>(IDLE);
  const [answer] = useState(createTypedAnswer);
  const activeRequest = useRef<ActiveRequest | null>(null);

  const screen: Screen = { setView, answer, activeRequest };

  useEffect(
    () => () => {
      activeRequest.current?.dispose();
      activeRequest.current = null;
      answer.reset();
    },
    [answer],
  );

  return {
    busy: view.phase === 'waiting' || view.phase === 'streaming',
    typedFrom: 'from' in view ? view.from : null,
    answer,
    start: (question: string, command: string) => runTurn(options, screen, question, command),
    stop: () => activeRequest.current?.stop(),
    showWholeAnswer: () => showWholeAnswer(screen),
    isActive: () => activeRequest.current !== null,
  };
}
