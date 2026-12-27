import { abandonReservation, settleReservation } from '@/features/ask/server/budget';
import { withinMs } from '@/features/ask/server/deadline';
import {
  type ChargedTokens,
  chargedTokens,
  decideSettlement,
  type SettledUsage,
} from '@/features/ask/server/decide-settlement';
import { releaseIdenticalQuestion } from '@/features/ask/server/dedup';
import { countAskGuardFinding } from '@/features/ask/server/guard-count';
import { isUsableTurn, persistAskInteraction } from '@/features/ask/server/interaction-log';
import { validateAnswer, withStreamAbort } from '@/features/ask/server/output-guard';
import type { AskContext } from '@/features/ask/server/preflight';
import {
  type AnswerSource,
  answerTimings,
  type RunState,
  USAGE_TIMED_OUT,
  withinDeadline,
} from '@/features/ask/server/stream-answer';
import { PROMPT_VERSION } from '@/features/ask/server/system-prompt';
import { countAskTokens, emitAskUsage } from '@/features/ask/server/usage';
import { ASK_FAILURE_REASON } from '@/features/ask/wire/failure-reason';
import type { PostHocVerdict } from '@/features/ask/wire/types';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';

type AskRun = {
  context: AskContext;
  state: RunState;
  usageOrTimeout: AnswerSource['usageOrTimeout'];
  streamEnded: Promise<void>;
};

async function readUsage(usageOrTimeout: AskRun['usageOrTimeout']): Promise<SettledUsage> {
  const usage = await withinDeadline(usageOrTimeout);
  if (usage === USAGE_TIMED_OUT) {
    return {
      resolved: false,
      billedInputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
  }
  const counts = countAskTokens(usage);
  return {
    resolved: true,
    billedInputTokens: counts.billedInputTokens,
    outputTokens: counts.outputTokens,
    cacheReadTokens: counts.cacheReadTokens,
    cacheWriteTokens: counts.cacheWriteTokens,
  };
}

function logCompletion(run: AskRun, usage: SettledUsage, guardVerdict: PostHocVerdict): void {
  const { requestId } = run.context;
  log.info('ask output-guard', {
    requestId,
    clean: guardVerdict.clean,
    findings: guardVerdict.findings,
    promptVersion: PROMPT_VERSION,
  });
  log.info('ask completed', {
    requestId,
    inputTokens: usage.billedInputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    outputTokens: usage.outputTokens,
    cacheHitRate: usage.billedInputTokens > 0 ? usage.cacheReadTokens / usage.billedInputTokens : 0,
    usageResolved: usage.resolved,
    status: run.state.status,
    truncated: run.state.truncated,
    ...answerTimings(run.state),
    promptVersion: PROMPT_VERSION,
  });
}

function wasStoppedByServer({ clientGone, failureReason }: RunState): boolean {
  return (
    clientGone ||
    failureReason === ASK_FAILURE_REASON.midStreamTimeout ||
    failureReason === ASK_FAILURE_REASON.interrupted
  );
}

function decisionFor(state: RunState, usage: SettledUsage) {
  return decideSettlement({
    usage,
    upstreamFailed: state.upstreamFailed,
    usageRejected: state.usageRejected,
    guardAborted: state.guardAbort !== null,
    stoppedByServer: wasStoppedByServer(state),
    receivedChars: state.receivedChars,
  });
}

async function settleFor({ context, state }: AskRun, usage: SettledUsage): Promise<ChargedTokens> {
  const decision = decisionFor(state, usage);
  if (decision !== null) await settleReservation(context, decision);
  return chargedTokens(usage, decision);
}

async function persist(
  { context, state }: Pick<AskRun, 'context' | 'state'>,
  charged: ChargedTokens,
  guardVerdict: PostHocVerdict,
): Promise<void> {
  const { requestId, fullQuestion, conversationId, startedAt } = context;
  await persistAskInteraction({
    requestId,
    ts: state.finishedAt ?? new Date().toISOString(),
    askedAt: startedAt,
    question: fullQuestion,
    answer: state.answerText,
    ...charged,
    durationMs: Date.now() - startedAt,
    status: state.status,
    ...(state.failureReason !== null && { reason: state.failureReason }),
    guard: guardVerdict,
    ...(conversationId !== undefined && { conversationId }),
  });
}

const ASK_TURN_WRITE_DEADLINE_MS = 750;

export async function rememberTurn(run: Omit<AskRun, 'streamEnded'>): Promise<void> {
  const { context, state } = run;
  const { requestId, ipHash, question, conversationId } = context;
  if (conversationId === undefined || state.guardAbort !== null) return;
  const guard = validateAnswer(state.answerText, state.status);
  if (!isUsableTurn({ status: state.status, answer: state.answerText, guard })) return;
  const remember = async (): Promise<void> => {
    const usage = await readUsage(run.usageOrTimeout);
    await persist(run, chargedTokens(usage, decisionFor(state, usage)), guard);
    await releaseIdenticalQuestion(ipHash, question, requestId);
  };
  state.turnWrite = remember().catch((err: unknown) => {
    log.error('ask turn could not be remembered', { requestId, error: describeError(err) });
  });
  await withinMs(state.turnWrite, ASK_TURN_WRITE_DEADLINE_MS);
}

async function emitMetrics(
  requestId: string,
  usage: SettledUsage,
  guardVerdict: PostHocVerdict,
): Promise<void> {
  emitAskUsage({
    requestId,
    usageResolved: usage.resolved,
    billedInputTokens: usage.billedInputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    outputTokens: usage.outputTokens,
  });
  await Promise.all(guardVerdict.findings.map((finding) => countAskGuardFinding(finding.kind)));
}

async function settleAndPersist(run: AskRun): Promise<void> {
  const usage = await readUsage(run.usageOrTimeout);
  const guardVerdict = withStreamAbort(
    validateAnswer(run.state.answerText, run.state.status),
    run.state.guardAbort,
  );
  logCompletion(run, usage, guardVerdict);
  const charged = await settleFor(run, usage);
  if (run.state.turnWrite === undefined) await persist(run, charged, guardVerdict);
  else await run.state.turnWrite;
  await emitMetrics(run.context.requestId, usage, guardVerdict);
}

export async function settleAskStream(run: AskRun): Promise<void> {
  const { requestId, ipHash, question } = run.context;
  await run.streamEnded;
  const { status, guardAbort } = run.state;
  const unanswered = status === 'aborted' || (status === 'errored' && guardAbort === null);
  const released = unanswered ? releaseIdenticalQuestion(ipHash, question, requestId) : undefined;
  try {
    await settleAndPersist(run);
  } catch (settleErr) {
    log.error('settle-and-persist failed', { requestId, error: describeError(settleErr) });
  }
  await released;
}

export async function recordUnstartedAsk(context: AskContext): Promise<void> {
  const { requestId, fullQuestion, conversationId } = context;
  log.info('ask cancelled before the model call', { requestId });
  await abandonReservation(context);
  await persistAskInteraction({
    requestId,
    ts: new Date().toISOString(),
    question: fullQuestion,
    answer: '',
    inputTokens: 0,
    outputTokens: 0,
    durationMs: Date.now() - context.startedAt,
    status: 'aborted',
    guard: validateAnswer('', 'aborted'),
    ...(conversationId !== undefined && { conversationId }),
  });
}
