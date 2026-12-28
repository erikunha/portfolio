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
import { outcomeOf, type TurnEnding, type TurnView } from './turn-outcome';
import { createTypedAnswer, type TypedAnswer } from './typed-answer';

type ActiveRequest = { stop: () => void; dispose: () => void };

const networkEnding = (): TurnEnding => ({ type: 'network', online: navigator.onLine });

const report = (error: unknown) => globalThis.reportError?.(error);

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
  conversation: RefObject<string | null>;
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
  setView(IDLE);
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

function writeOutcome(options: AskStreamOptions, screen: Screen, turn: Turn, ending: TurnEnding) {
  try {
    const { ui, nextId } = options;
    const { message, error, detail } = outcomeOf(ending, turn, copyFor(options));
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
    return { message, answerId: turn.text && !message ? lines[0]?.id : undefined };
  } catch (error) {
    abandonTurn(options, screen, turn);
    throw error;
  }
}

function abandonTurn(options: AskStreamOptions, screen: Screen, turn: Turn) {
  const { message } = outcomeOf({ type: 'defect' }, turn, copyFor(options));
  const text = `${options.ui.errorPrefix} ${message}`;
  options.dispatch({ type: TranscriptAction.Remove, id: turn.id });
  options.dispatch({
    type: TranscriptAction.Append,
    lines: [{ id: options.nextId(), kind: ShellLineKind.Error, text }],
  });
  finishTyping(screen, undefined);
  options.restoreInput(turn.command);
}

function publishTurn(options: AskStreamOptions, screen: Screen, turn: Turn, ending: TurnEnding) {
  screen.activeRequest.current = null;
  try {
    const { message, answerId } = writeOutcome(options, screen, turn, ending);
    finishTyping(screen, answerId);
    if (turn.text && !message) options.announce(options.ui.complete);
    else options.restoreInput(turn.command);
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
  const watchdog = createWatchdog(() => turn.finish({ type: 'timeout' }));
  const end = () => {
    turn.done = true;
    watchdog.stop();
    request.abort();
  };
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
      end();
      publishTurn(options, screen, turn, ending);
    },
  };
  screen.activeRequest.current = {
    stop: () => {
      end();
      publishTurn(options, screen, turn, { type: 'stop' });
    },
    dispose: end,
  };
  return turn;
}

function showWaiting(options: AskStreamOptions, screen: Screen, turn: Turn) {
  screen.setView({ phase: 'waiting' });
  options.dispatch({
    type: TranscriptAction.Append,
    lines: [{ id: turn.id, kind: ShellLineKind.Loading, text: '' }],
  });
  options.announce(options.ui.thinking);
  turn.keepAlive();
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
  const conversationId = conversationIdForAsk(screen.conversation.current);
  screen.conversation.current = conversationId;
  const request = createAskRequest({ question, locale, conversationId });
  const turn = openTurn(options, screen, command, request);
  try {
    showWaiting(options, screen, turn);
    const response = await request.send().catch(() => undefined);
    if (!response) {
      turn.finish(networkEnding());
      return;
    }
    if (turn.done) {
      response.body?.cancel().catch(() => undefined);
      return;
    }
    turn.loggedId = recordRequest(response, ui.requestIdHeader, conversationId);
    if (!response.ok) {
      await finishRejected(response, turn);
      return;
    }
    const reader = request.openReader(response);
    if (reader) await readAnswer(reader, options, screen, turn);
    else turn.finish({ type: 'noBody' });
  } catch (error) {
    report(error);
    turn.finish({ type: 'defect' });
  }
}

export function useAskStream(options: AskStreamOptions) {
  const [view, setView] = useState<TurnView>(IDLE);
  const [answer] = useState(createTypedAnswer);
  const activeRequest = useRef<ActiveRequest | null>(null);

  const conversation = useRef<string | null>(null);

  const screen: Screen = { setView, answer, activeRequest, conversation };

  useEffect(() => {
    try {
      activeRequest.current?.stop();
    } catch (error) {
      report(error);
    }
    return () => {
      activeRequest.current?.dispose();
      answer.reset();
      setView(IDLE);
    };
  }, [answer]);

  return {
    busy: view.phase === 'waiting' || view.phase === 'streaming',
    typedFrom: 'from' in view ? view.from : null,
    answer,
    start: (question: string, command: string) => runTurn(options, screen, question, command),
    stop: () => activeRequest.current?.stop(),
    showWholeAnswer: () => showWholeAnswer(screen),
    leaveConversation: () => {
      conversation.current = null;
    },
    isActive: () => activeRequest.current !== null,
  };
}
