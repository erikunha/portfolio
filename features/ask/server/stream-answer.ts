import { type FinishReason, streamText } from 'ai';
import { SHELL_LIMITS } from '@/content/shell-limits';
import {
  classifyFinish,
  FINISH_REASON_INTERRUPTED,
  type FinishOutcome,
} from '@/features/ask/server/classify-finish';
import { buildAskMessages, mintQuestionSentinel } from '@/features/ask/server/conversation';
import { DEADLINE_PASSED, withinMs } from '@/features/ask/server/deadline';
import { ASK_GATEWAY_OPTIONS } from '@/features/ask/server/gateway-route';
import type { AskInteractionStatus } from '@/features/ask/server/interaction-log';
import { ASK_MODEL } from '@/features/ask/server/model';
import { createStreamGuard, type GuardVerdict } from '@/features/ask/server/output-guard';
import type { AskContext } from '@/features/ask/server/preflight';
import { PROMPT_VERSION, SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import type { AskFailureReason } from '@/features/ask/wire/failure-reason';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';

const REQUEST_TIMEOUT_MS = 30_000;

const TELEMETRY_FUNCTION_ID = 'ask';

const ANSWER_WITHOUT_THINKING = { anthropic: { thinking: { type: 'disabled' } } } as const;

const STALL_HEADROOM_MS = 3_000;

export const ASK_STALL_LIMIT_MS = SHELL_LIMITS.requestTimeoutMs - STALL_HEADROOM_MS;

const MID_STREAM_TIMEOUT_MESSAGE = 'mid-stream timeout';

const USAGE_RESOLVE_TIMEOUT_MS = 1_000;

export const USAGE_TIMED_OUT = Symbol('usage-timeout');

const CLIENT_GONE = Symbol('client-gone');

const ANSWER_ENDED = new DOMException('the answer ended before the model call', 'AbortError');

type ModelCallTiming = {
  startedAt: number;
  firstTextAt: number | null;
  endedAt: number | null;
  finishReason: FinishReason | null;
};

export type RunState = {
  modelCall: ModelCallTiming;
  upstreamFailed: boolean;
  usageRejected: boolean;
  clientGone: boolean;
  receivedChars: number;
  lastSentAt: number;
  status: AskInteractionStatus;
  failureReason: AskFailureReason | null;
  truncated: boolean;
  answerText: string;
  finishedAt?: string;
  turnWrite?: Promise<void>;
  guardAbort: Extract<GuardVerdict, { ok: false }>['reason'] | null;
};

export type AnswerEvent =
  { kind: 'text'; text: string } | { kind: 'ending'; outcome: FinishOutcome };

type AnswerRead = {
  requestId: string;
  state: RunState;
  iterator: AsyncIterator<string>;
  clientGoneSignal: Promise<typeof CLIENT_GONE>;
  finishReason: () => PromiseLike<FinishReason>;
  deadline: AbortSignal;
  earlierAnswers: readonly string[];
};

export async function withinDeadline<T>(p: Promise<T>): Promise<T | typeof USAGE_TIMED_OUT> {
  const settled = await withinMs(p, USAGE_RESOLVE_TIMEOUT_MS);
  return settled === DEADLINE_PASSED ? USAGE_TIMED_OUT : settled;
}

export function isMidStreamTimeout(error: unknown): boolean {
  return error instanceof Error && error.message === MID_STREAM_TIMEOUT_MESSAGE;
}

function requestAnswer(context: AskContext, state: RunState, abortSignal: AbortSignal) {
  const { requestId, question, answerLocale, history = [] } = context;
  return streamText({
    model: ASK_MODEL,
    maxOutputTokens: ASK_MAX_OUTPUT_TOKENS,
    providerOptions: { ...ANSWER_WITHOUT_THINKING, gateway: ASK_GATEWAY_OPTIONS },
    abortSignal,
    telemetry: { functionId: TELEMETRY_FUNCTION_ID, recordInputs: false, recordOutputs: false },
    instructions: {
      role: 'system',
      content: SYSTEM_TEXT,
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    },
    messages: buildAskMessages({
      question,
      history,
      locale: answerLocale,
      sentinel: mintQuestionSentinel(),
    }),
    onError({ error }) {
      state.upstreamFailed = true;
      log.error('ask upstream error', { requestId, error: describeError(error) });
    },
  });
}

async function nextChunk(read: AnswerRead): Promise<IteratorResult<string> | typeof CLIENT_GONE> {
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const quietLeftMs = read.state.lastSentAt + ASK_STALL_LIMIT_MS - Date.now();
  try {
    return await Promise.race([
      read.iterator.next(),
      read.clientGoneSignal,
      new Promise<never>((_, reject) => {
        watchdog = setTimeout(
          () => reject(new Error(MID_STREAM_TIMEOUT_MESSAGE)),
          Math.max(0, quietLeftMs),
        );
      }),
    ]);
  } finally {
    if (watchdog !== undefined) clearTimeout(watchdog);
  }
}

async function classifyStreamEnd({
  state,
  finishReason,
  deadline,
}: AnswerRead): Promise<FinishOutcome> {
  const reason = state.upstreamFailed
    ? undefined
    : await withinDeadline(Promise.resolve(finishReason()).catch(() => undefined));
  const finished = reason !== undefined && reason !== USAGE_TIMED_OUT;
  if (finished) state.modelCall.finishReason = reason;
  return classifyFinish({
    source: 'stream-end',
    upstreamFailed: state.upstreamFailed,
    finishReason: !finished && deadline.aborted ? FINISH_REASON_INTERRUPTED : reason,
  });
}

async function* readAnswers(read: AnswerRead): AsyncGenerator<AnswerEvent, void, void> {
  const { requestId, state } = read;
  const guard = createStreamGuard(read.earlierAnswers);
  while (!state.clientGone) {
    const next = await nextChunk(read);
    if (next === CLIENT_GONE) return;
    if (next.done) {
      yield { kind: 'ending', outcome: await classifyStreamEnd(read) };
      return;
    }
    state.receivedChars += next.value.length;
    state.modelCall.firstTextAt ??= performance.now();
    const verdict = guard.inspect(next.value);
    if (!verdict.ok) {
      state.guardAbort = verdict.reason;
      log.info('ask output-guard layer-1 abort', {
        requestId,
        reason: verdict.reason,
        promptVersion: PROMPT_VERSION,
      });
      yield {
        kind: 'ending',
        outcome: classifyFinish({ source: 'guard-abort', reason: verdict.reason }),
      };
      return;
    }
    yield { kind: 'text', text: next.value };
  }
}

export function answerTimings({ modelCall }: RunState) {
  const { startedAt, firstTextAt, endedAt, finishReason } = modelCall;
  return {
    ttftMs: firstTextAt === null ? null : Math.round(firstTextAt - startedAt),
    durationMs: endedAt === null ? null : Math.round(endedAt - startedAt),
    finishReason,
  };
}

export function createAnswerSource(context: AskContext, state: RunState) {
  const upstream = new AbortController();
  const deadline = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const result = requestAnswer(context, state, AbortSignal.any([deadline, upstream.signal]));

  const usageOrTimeout = Promise.resolve(result.usage).catch(
    (error: unknown): typeof USAGE_TIMED_OUT => {
      if (error !== ANSWER_ENDED) state.usageRejected = true;
      return USAGE_TIMED_OUT;
    },
  );

  const abortModelCall = (): void => upstream.abort(ANSWER_ENDED);
  const endUnfinishedModelCall = (): void => {
    if (state.guardAbort === null) abortModelCall();
    else withinDeadline(usageOrTimeout).then(abortModelCall, abortModelCall);
  };

  let notifyClientGone: () => void = () => undefined;
  const clientGoneSignal = new Promise<typeof CLIENT_GONE>((resolve) => {
    notifyClientGone = () => resolve(CLIENT_GONE);
  });

  return {
    usageOrTimeout,
    disconnect(): void {
      state.clientGone = true;
      notifyClientGone();
      upstream.abort();
    },
    open() {
      const iterator = result.textStream[Symbol.asyncIterator]();
      return {
        events: readAnswers({
          requestId: context.requestId,
          state,
          iterator,
          clientGoneSignal,
          finishReason: () => result.finishReason,
          deadline,
          earlierAnswers: (context.history ?? []).map((turn) => turn.answer),
        }),
        release(): void {
          Promise.resolve(iterator.return?.()).catch(() => undefined);
          if (state.modelCall.finishReason === null) endUnfinishedModelCall();
        },
      };
    },
  };
}

export type AnswerSource = ReturnType<typeof createAnswerSource>;
