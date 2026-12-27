import { askErrors } from '@/content/ask-errors';
import { abandonReservation } from '@/features/ask/server/budget';
import { linkAskTurn } from '@/features/ask/server/interaction-log';
import { type AskContext, askError, preflightAsk } from '@/features/ask/server/preflight';
import { createAnswerSource, type RunState } from '@/features/ask/server/stream-answer';
import { encodeAnswerStream } from '@/features/ask/server/stream-encoding';
import {
  recordUnstartedAsk,
  rememberTurn,
  settleAskStream,
} from '@/features/ask/server/stream-settlement';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { REQUEST_ID_HEADER } from '@/lib/http/stream-protocol';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { afterResponse } from '@/lib/server/after-response';

export type AskStream = {
  readable: ReadableStream<Uint8Array>;
  settle: () => Promise<void>;
  disconnect: () => void;
};

export type AskStart =
  | { ok: false; response: Response }
  | { ok: true; requestId: string; readable: ReadableStream<Uint8Array> };

export function createAskStream(context: AskContext): AskStream {
  const state: RunState = {
    modelCall: {
      startedAt: performance.now(),
      firstTextAt: null,
      endedAt: null,
      finishReason: null,
    },
    upstreamFailed: false,
    usageRejected: false,
    clientGone: false,
    receivedChars: 0,
    lastSentAt: context.startedAt,
    status: 'completed',
    failureReason: null,
    truncated: false,
    answerText: '',
    guardAbort: null,
  };

  const source = createAnswerSource(context, state);
  const { readable, ended } = encodeAnswerStream({
    source,
    state,
    requestId: context.requestId,
    locale: context.answerLocale,
    beforeClose: () => rememberTurn({ context, state, usageOrTimeout: source.usageOrTimeout }),
  });

  const settle = (): Promise<void> =>
    settleAskStream({
      context,
      state,
      usageOrTimeout: source.usageOrTimeout,
      streamEnded: ended,
    });

  return { readable, settle, disconnect: () => source.disconnect() };
}

async function openStream(context: AskContext): Promise<AskStream | Response> {
  try {
    return createAskStream(context);
  } catch (startErr) {
    log.error('ask stream could not start', {
      requestId: context.requestId,
      error: describeError(startErr),
    });
    await abandonReservation(context);
    return askError(
      context.requestId,
      askErrors[context.answerLocale].interrupted,
      HTTP_STATUS.internalServerError,
    );
  }
}

function onVisitorGone(signal: AbortSignal, leave: () => void): void {
  if (signal.aborted) leave();
  else signal.addEventListener('abort', leave, { once: true });
}

function dropUnstartedAsk(context: AskContext): AskStart {
  afterResponse(() => recordUnstartedAsk(context));
  const headers = { [REQUEST_ID_HEADER]: context.requestId };
  return { ok: false, response: new Response(null, { status: HTTP_STATUS.noContent, headers }) };
}

function listenUntilSettled(visitor: Request, stream: AskStream): void {
  onVisitorGone(visitor.signal, stream.disconnect);
  afterResponse(async () => {
    try {
      await stream.settle();
    } finally {
      visitor.signal.removeEventListener('abort', stream.disconnect);
    }
  });
}

export async function startAsk(req: Request, visitor: Request = req): Promise<AskStart> {
  const preflight = await preflightAsk(req);
  if (!preflight.ok) return preflight;

  if (visitor.signal.aborted) return dropUnstartedAsk(preflight.context);

  const linked = linkAskTurn(preflight.context.requestId, preflight.context.conversationId);
  const stream = await openStream(preflight.context);
  await linked;
  if (stream instanceof Response) return { ok: false, response: stream };
  listenUntilSettled(visitor, stream);
  return { ok: true, requestId: preflight.context.requestId, readable: stream.readable };
}
