import { askErrors } from '@/content/ask-errors';
import type { SiteLocale } from '@/content/site-locale';
import {
  type ClientEnding,
  classifyFinish,
  type FinishOutcome,
  statusAfterClose,
} from '@/features/ask/server/classify-finish';
import { GUARD_ABORT_PREFIX } from '@/features/ask/server/output-guard';
import {
  type AnswerEvent,
  type AnswerSource,
  isMidStreamTimeout,
  type RunState,
} from '@/features/ask/server/stream-answer';
import { createWordHold } from '@/features/ask/server/word-hold';
import { REFUSAL_PREFIX, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';

type AnswerDelivery = {
  source: AnswerSource;
  state: RunState;
  requestId: string;
  locale: SiteLocale;
  beforeClose: () => Promise<void>;
};

type FrameWriter = {
  text: (chunk: string) => void;
  ending: (ending: ClientEnding) => void;
};

type Send = (chunk: Uint8Array) => boolean;

function createSend(
  state: RunState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): Send {
  return (chunk) => {
    if (state.clientGone) return false;
    try {
      controller.enqueue(chunk);
    } catch {
      state.clientGone = true;
      return false;
    }
    state.lastSentAt = Date.now();
    return true;
  };
}

function createFrameWriter(send: Send, state: RunState, locale: SiteLocale): FrameWriter {
  const enc = new TextEncoder();
  const wordHold = createWordHold();
  const sendText = (text: string): void => {
    if (text.length > 0 && send(enc.encode(text))) state.answerText += text;
  };
  const sendError = (message: string): void => {
    send(enc.encode(`${STREAM_ERR_SENTINEL}${message}`));
  };
  const sendHeldWord = (): void => {
    sendText(wordHold.flush());
  };
  return {
    text(chunk) {
      sendText(wordHold.push(chunk));
    },
    ending(ending) {
      switch (ending.kind) {
        case 'none':
          sendHeldWord();
          return;
        case 'truncation':
          send(enc.encode(askErrors[locale].truncation));
          return;
        case 'refusal':
          sendHeldWord();
          sendError(`${REFUSAL_PREFIX}${askErrors[locale].refused}`);
          return;
        case 'interrupted':
          sendHeldWord();
          sendError(askErrors[locale].interrupted);
          return;
        case 'guard-abort':
          sendError(`${GUARD_ABORT_PREFIX}${ending.reason}`);
          return;
      }
    },
  };
}

function finishWith(outcome: FinishOutcome, state: RunState, frames: FrameWriter): void {
  state.status = outcome.status;
  state.failureReason = outcome.failureReason;
  state.truncated = outcome.truncated;
  frames.ending(outcome.ending);
}

function writeAnswer(answer: AnswerEvent, state: RunState, frames: FrameWriter): void {
  if (answer.kind === 'ending') {
    finishWith(answer.outcome, state, frames);
    return;
  }
  frames.text(answer.text);
}

function writeStreamFailure(
  streamErr: unknown,
  { state, requestId }: AnswerDelivery,
  frames: FrameWriter,
): void {
  const outcome = classifyFinish({
    source: 'stream-error',
    midStreamTimeout: isMidStreamTimeout(streamErr),
  });
  state.status = outcome.status;
  state.failureReason = outcome.failureReason;
  log.error('ask stream failed', { requestId, error: describeError(streamErr) });
  frames.ending(outcome.ending);
}

function closeBody(controller: ReadableStreamDefaultController<Uint8Array>): void {
  try {
    controller.close();
  } catch {
    return;
  }
}

async function deliverAnswer(
  delivery: AnswerDelivery,
  controller: ReadableStreamDefaultController<Uint8Array>,
  finishStream: () => void,
): Promise<void> {
  const { source, state, locale } = delivery;
  const frames = createFrameWriter(createSend(state, controller), state, locale);
  const answers = source.open();
  try {
    for await (const answer of answers.events) writeAnswer(answer, state, frames);
  } catch (streamErr) {
    if (!state.clientGone) writeStreamFailure(streamErr, delivery, frames);
  } finally {
    state.modelCall.endedAt = performance.now();
    state.status = statusAfterClose(state.status, state.clientGone);
    state.finishedAt = new Date().toISOString();
    await delivery.beforeClose();
    closeBody(controller);
    answers.release();
    finishStream();
  }
}

export function encodeAnswerStream(delivery: AnswerDelivery): {
  readable: ReadableStream<Uint8Array>;
  ended: Promise<void>;
} {
  let finishStream: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => {
    finishStream = resolve;
  });

  const readable = new ReadableStream<Uint8Array>({
    start: (controller) => deliverAnswer(delivery, controller, finishStream),
    cancel: () => delivery.source.disconnect(),
  });

  return { readable, ended };
}
