import { type AskErrors, askErrors } from '@/content/ask-errors';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import {
  abandonReservation,
  type BudgetRefusalReason,
  reserveBudget,
} from '@/features/ask/server/budget';
import type { ConversationTurn } from '@/features/ask/server/conversation';
import { readHistory } from '@/features/ask/server/conversation-history';
import { checkIdenticalQuestion, releaseIdenticalQuestion } from '@/features/ask/server/dedup';
import { isInjectionAttempt, screenHistory } from '@/features/ask/server/injection';
import { type AskRefusalStatus, countAskRefusal } from '@/features/ask/server/refusal-count';
import { PROMPT_VERSION } from '@/features/ask/server/system-prompt';
import { parseConversationId } from '@/features/ask/wire/conversation-id';
import { ASK_MAX_OUTPUT_TOKENS, ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';
import { env } from '@/lib/env';
import { HTTP_STATUS } from '@/lib/http/http-status';
import {
  REQUEST_ID_HEADER,
  RETRY_AFTER_HEADER,
  retryAfterSeconds,
} from '@/lib/http/stream-protocol';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { getAskLimit } from '@/lib/rate-limit/rate-limit';
import { isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';
import { afterResponse } from '@/lib/server/after-response';
import { isForeignRequest } from '@/lib/server/fetch-metadata';
import { clientRateLimitKey, type RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { readBoundedBody } from '@/lib/server/read-body';
import { localeFromRequest } from '@/lib/server/request-locale';
import { err, hasUnsupportedContentType } from '@/lib/server/route';

const ON_KEYWORD = 'true';
const OFF_KEYWORDS: ReadonlySet<string> = new Set(['false', '0', 'off', 'no', 'disabled']);

const MAX_ASK_BODY_BYTES = 8_192;

const BUDGET_REFUSALS: Record<
  BudgetRefusalReason,
  { status: AskRefusalStatus; message: keyof AskErrors }
> = {
  month: { status: 'budget-exhausted', message: 'budget' },
  day: { status: 'budget-exhausted', message: 'budgetDaily' },
  store: { status: 'budget-store-unavailable', message: 'unavailable' },
};

export type AskContext = {
  requestId: string;
  ipHash: string | null;
  startedAt: number;
  question: string;
  fullQuestion: string;
  answerLocale: SiteLocale;
  conversationId?: string;
  history?: ConversationTurn[];
  reserved: number;
  budgetKey: string;
  dailyKey: string;
};

export type PreflightResult = { ok: false; response: Response } | { ok: true; context: AskContext };

function siteLocaleOf(value: unknown): SiteLocale | null {
  return value === SITE_LOCALE.pt || value === SITE_LOCALE.en ? value : null;
}

export function askError(
  requestId: string,
  error: string,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error },
    { status, headers: { [REQUEST_ID_HEADER]: requestId, ...headers } },
  );
}

function reject(response: Response): PreflightResult {
  return { ok: false, response };
}

type AskRateDecision =
  { limited: false } | { limited: true; retryAfter: number | null; repeat: boolean };

const NOT_LIMITED = { limited: false } as const;

async function checkRateLimit(identifier: RateLimitIdentifier): Promise<AskRateDecision> {
  try {
    const { success, reset, repeat } = await getAskLimit().limit(identifier);
    if (success) return NOT_LIMITED;
    return {
      limited: true,
      retryAfter: retryAfterSeconds(reset, Date.now()),
      repeat: repeat === true,
    };
  } catch (limitErr) {
    if (isRedisNotConfigured(limitErr)) noteRedisSkipped();
    else {
      log.error('ask rate-limit check failed, allowing through', {
        error: describeError(limitErr),
      });
    }
    return NOT_LIMITED;
  }
}

type ParsedQuestion =
  | {
      ok: true;
      question: string;
      fullQuestion: string;
      answerLocale: SiteLocale;
      conversationId: string | null;
    }
  | { ok: false; reason: 'question required' | 'invalid body' };

function parseQuestion(
  bytes: Uint8Array | null | undefined,
  pageLocale: SiteLocale,
): ParsedQuestion {
  try {
    const rawBody: unknown = JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array()));
    const body =
      typeof rawBody === 'object' && rawBody !== null && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : {};
    const q = body.question;
    if (typeof q !== 'string' || !q.trim()) return { ok: false, reason: 'question required' };
    const conversationId =
      body.conversationId === undefined ? null : parseConversationId(body.conversationId);
    if (body.conversationId !== undefined && conversationId === null) {
      return { ok: false, reason: 'invalid body' };
    }
    const fullQuestion = q.trim();
    return {
      ok: true,
      question: fullQuestion.slice(0, ASK_MAX_QUESTION_CHARS),
      fullQuestion,
      answerLocale: siteLocaleOf(body.locale) ?? pageLocale,
      conversationId,
    };
  } catch {
    return { ok: false, reason: 'invalid body' };
  }
}

function checkEntryGate(req: Request, requestId: string, pageLocale: SiteLocale): Response | null {
  const askFlag = (env.ASK_ENABLED ?? '').trim().toLowerCase();
  if (askFlag !== '' && askFlag !== ON_KEYWORD) {
    if (!OFF_KEYWORDS.has(askFlag)) {
      log.warn('ask kill switch value not recognized, refusing', {
        requestId,
        askEnabled: askFlag,
        accepted: ON_KEYWORD,
      });
    }
    return askError(requestId, askErrors[pageLocale].unavailable, HTTP_STATUS.serviceUnavailable);
  }
  if (isForeignRequest(req)) {
    return askError(requestId, askErrors[pageLocale].forbiddenOrigin, HTTP_STATUS.forbidden);
  }
  return null;
}

type Caller = {
  requestId: string;
  rateLimitKey: RateLimitIdentifier;
};

function recordRefusal(
  { requestId, rateLimitKey }: Caller,
  status: AskRefusalStatus,
  opts?: { count: boolean },
): void {
  log.info('ask refused', { requestId, ipHash: rateLimitKey, status });
  if (opts?.count !== false) afterResponse(() => countAskRefusal(status));
}

function rateLimited(
  requestId: string,
  pageLocale: SiteLocale,
  retryAfter: number | null,
): PreflightResult {
  return reject(
    askError(
      requestId,
      askErrors[pageLocale].rateLimited,
      HTTP_STATUS.tooManyRequests,
      retryAfter === null ? {} : { [RETRY_AFTER_HEADER]: String(retryAfter) },
    ),
  );
}

function rejectUnparsed(
  { requestId, rateLimitKey }: Caller,
  reason: 'question required' | 'invalid body',
  pageLocale: SiteLocale,
): PreflightResult {
  log.info(`ask rejected: ${reason}`, { requestId, ipHash: rateLimitKey });
  const message =
    reason === 'question required'
      ? askErrors[pageLocale].questionRequired
      : askErrors[pageLocale].invalidBody;
  return reject(askError(requestId, message, HTTP_STATUS.badRequest));
}

async function admitQuestion(
  caller: Caller,
  question: string,
  answerLocale: SiteLocale,
): Promise<
  | { ok: false; response: Response }
  | {
      ok: true;
      lockOwner: RateLimitIdentifier | null;
      reserved: number;
      budgetKey: string;
      dailyKey: string;
    }
> {
  const { requestId, rateLimitKey } = caller;
  if (isInjectionAttempt(question)) {
    return { ok: false, response: rejectInjection(caller, answerLocale) };
  }

  const lock = await checkIdenticalQuestion(rateLimitKey, question, requestId);
  if (!lock.allowed) {
    recordRefusal(caller, 'dedup-rejected');
    const message = askErrors[answerLocale].duplicate;
    return { ok: false, response: askError(requestId, message, HTTP_STATUS.tooManyRequests) };
  }

  const lockOwner = lock.held ? rateLimitKey : null;
  const reservation = await reserveBudget(ASK_MAX_OUTPUT_TOKENS);
  if (!reservation.allowed) {
    const refusal = BUDGET_REFUSALS[reservation.reason];
    recordRefusal(caller, refusal.status);
    await releaseIdenticalQuestion(lockOwner, question, requestId);
    const message = askErrors[answerLocale][refusal.message];
    return { ok: false, response: askError(requestId, message, HTTP_STATUS.serviceUnavailable) };
  }
  const { reserved, budgetKey, dailyKey } = reservation;
  return { ok: true, lockOwner, reserved, budgetKey, dailyKey };
}

function rejectInjection({ requestId, rateLimitKey }: Caller, locale: SiteLocale): Response {
  log.info('ask rejected: prompt-injection pattern', { requestId, ipHash: rateLimitKey });
  return askError(requestId, askErrors[locale].injection, HTTP_STATUS.badRequest);
}

async function admitConversation(
  caller: Caller,
  question: string,
  answerLocale: SiteLocale,
  conversationId: string | null,
) {
  const historyRead = readHistory(conversationId, caller.requestId);
  const admission = await admitQuestion(caller, question, answerLocale);
  if (!admission.ok) return admission;
  const history = await historyRead;
  const verdict = screenHistory(history, question);
  if (verdict === 'send') return { ...admission, history };
  if (verdict === 'drop') {
    log.warn('ask history dropped: prompt-injection pattern', { requestId: caller.requestId });
    return { ...admission, history: [] };
  }
  const { lockOwner, reserved, budgetKey, dailyKey } = admission;
  await abandonReservation({
    requestId: caller.requestId,
    reserved,
    budgetKey,
    dailyKey,
    ipHash: lockOwner,
    question,
  });
  return { ok: false as const, response: rejectInjection(caller, answerLocale) };
}

async function identifyCaller(req: Request, requestId: string): Promise<Caller> {
  const rateLimitKey = await clientRateLimitKey(req);
  log.info('ask request received', { requestId, promptVersion: PROMPT_VERSION });
  return { requestId, rateLimitKey };
}

export async function preflightAsk(req: Request): Promise<PreflightResult> {
  const pageLocale = localeFromRequest(req);
  const requestId = crypto.randomUUID();
  const gated = checkEntryGate(req, requestId, pageLocale);
  if (gated !== null) return reject(gated);

  const startedAt = Date.now();
  const caller = await identifyCaller(req, requestId);

  const decision = await checkRateLimit(caller.rateLimitKey);
  if (decision.limited) {
    recordRefusal(caller, 'rate-limited', { count: !decision.repeat });
    return rateLimited(requestId, pageLocale, decision.retryAfter);
  }

  if (hasUnsupportedContentType(req)) {
    const message = askErrors[pageLocale].invalidBody;
    return reject(askError(requestId, message, HTTP_STATUS.unsupportedMediaType));
  }

  const bounded = await readBoundedBody(req, MAX_ASK_BODY_BYTES);
  if (!bounded.ok) {
    const { status, code, message } = bounded;
    return reject(err({ requestId, status, code, message }));
  }

  const parsed = parseQuestion(bounded.bytes, pageLocale);
  if (!parsed.ok) return rejectUnparsed(caller, parsed.reason, pageLocale);
  const { question, fullQuestion, answerLocale, conversationId } = parsed;

  const admission = await admitConversation(caller, question, answerLocale, conversationId);
  if (!admission.ok) return reject(admission.response);
  const { lockOwner, reserved, budgetKey, dailyKey, history } = admission;

  return {
    ok: true,
    context: {
      requestId,
      ipHash: lockOwner,
      startedAt,
      question,
      fullQuestion,
      answerLocale,
      ...(conversationId === null ? {} : { conversationId }),
      history,
      reserved,
      budgetKey,
      dailyKey,
    },
  };
}
