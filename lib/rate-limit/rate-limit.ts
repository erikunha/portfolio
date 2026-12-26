import { type Duration, Ratelimit } from '@upstash/ratelimit';
import { withTimeout } from '@/lib/http/with-timeout';
import { log } from '@/lib/log/log';
import { ASK_DAILY_REQUESTS, ASK_HOURLY_REQUESTS } from '@/lib/rate-limit/ask-limits';
import { FORGET_WINDOW, FORGET_WINDOW_REQUESTS } from '@/lib/rate-limit/forget-limits';
import { getRedis, isRedisNotConfigured } from '@/lib/redis/redis';
import { createFallbackLimiter, createRefusalMemory } from '@/lib/server/fallback-limit';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';

export type LimitResult = { success: boolean; reset?: number; reason?: string; repeat?: true };
type Decide = (identifier: RateLimitIdentifier) => Promise<LimitResult>;
type SpentUntil = (identifier: RateLimitIdentifier) => Promise<number | undefined>;
type LaterWindow = { decide: Decide; spentUntil: SpentUntil };

export interface ClientRateLimiter {
  limit(identifier: RateLimitIdentifier): Promise<LimitResult>;
}

export interface GlobalRateLimiter {
  limit(): Promise<LimitResult>;
}

type LimiterSpec = {
  algorithm: 'slidingWindow' | 'fixedWindow';
  limit: number;
  window: Duration;
  prefix: string;
  timeoutMs?: number;
};

const ERROR_LOG_DAILY_CAP = 500;
const ERROR_LOG_IP_DAILY_CAP = 50;
const ERROR_LOG_GLOBAL_KEY = 'global';
const ERROR_SERVER_DAILY_CAP = 100;
const CSP_COUNT_DAILY_CAP = 500;
const ERROR_SERVER_GLOBAL_KEY = 'global';
const CSP_COUNT_GLOBAL_KEY = 'global';
const VITALS_DAILY_CAP = 20_000;
const VITALS_IP_DAILY_CAP = 40;
const VITALS_GLOBAL_KEY = 'global';
const CONTACT_DAILY_CAP = 10;
const CONTACT_TIMEOUT_MS = 1_000;
const UNSTORED_SEND_CAP = 20;
const UNSTORED_SEND_WINDOW = '24 h';
const UNSTORED_SEND_KEY = 'unstored' as RateLimitIdentifier;
const VITALS_AUTOMATED_DAILY_CAP = 5_000;
const VITALS_AUTOMATED_IP_DAILY_CAP = 40;
const FALLBACK_MAX_KEYS = 5_000;
const WINDOW_UNIT_MS = { m: 60_000, h: 3_600_000 } as const;

const LIMITERS = {
  vitals: { algorithm: 'slidingWindow', limit: 30, window: '1 m', prefix: 'rl:vitals' },
  vitalsDaily: {
    algorithm: 'fixedWindow',
    limit: VITALS_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:vitals:day',
  },
  vitalsIpDaily: {
    algorithm: 'fixedWindow',
    limit: VITALS_IP_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:vitals:ipday',
  },
  vitalsAutomatedDaily: {
    algorithm: 'fixedWindow',
    limit: VITALS_AUTOMATED_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:vitals:auto:day',
  },
  vitalsAutomatedIpDaily: {
    algorithm: 'fixedWindow',
    limit: VITALS_AUTOMATED_IP_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:vitals:auto:ipday',
  },
  ask: { algorithm: 'slidingWindow', limit: ASK_HOURLY_REQUESTS, window: '1 h', prefix: 'rl:ask' },
  askDaily: {
    algorithm: 'fixedWindow',
    limit: ASK_DAILY_REQUESTS,
    window: '24 h',
    prefix: 'rl:ask:day',
  },
  contact: {
    algorithm: 'slidingWindow',
    limit: 3,
    window: '10 m',
    prefix: 'rl:contact',
    timeoutMs: CONTACT_TIMEOUT_MS,
  },
  contactDaily: {
    algorithm: 'fixedWindow',
    limit: CONTACT_DAILY_CAP,
    window: '24 h',
    prefix: 'rl:contact:day',
    timeoutMs: CONTACT_TIMEOUT_MS,
  },
  mcp: { algorithm: 'slidingWindow', limit: 60, window: '1 m', prefix: 'rl:mcp' },
  healthz: { algorithm: 'slidingWindow', limit: 120, window: '1 m', prefix: 'rl:healthz' },
  lighthouse: { algorithm: 'slidingWindow', limit: 30, window: '1 m', prefix: 'rl:lighthouse' },
  cspReport: { algorithm: 'slidingWindow', limit: 60, window: '1 m', prefix: 'rl:csp-report' },
  errorLog: { algorithm: 'slidingWindow', limit: 10, window: '1 m', prefix: 'rl:errlog' },
  errorServerDaily: {
    algorithm: 'fixedWindow',
    limit: ERROR_SERVER_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:errsrv:day',
  },
  cspCountDaily: {
    algorithm: 'fixedWindow',
    limit: CSP_COUNT_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:csp-report:day',
  },
  errorLogDaily: {
    algorithm: 'fixedWindow',
    limit: ERROR_LOG_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:errlog:day',
  },
  errorLogIpDaily: {
    algorithm: 'fixedWindow',
    limit: ERROR_LOG_IP_DAILY_CAP,
    window: '1 d',
    prefix: 'rl:errlog:ipday',
  },
  forget: {
    algorithm: 'slidingWindow',
    limit: FORGET_WINDOW_REQUESTS,
    window: FORGET_WINDOW,
    prefix: 'rl:forget',
  },
} as const satisfies Record<string, LimiterSpec>;

type LimiterName = keyof typeof LIMITERS;

const limiters = new Map<LimiterName, Ratelimit>();

function limiterFor(name: LimiterName): Ratelimit {
  const cached = limiters.get(name);
  if (cached) return cached;
  const { algorithm, limit, window, prefix, timeoutMs }: LimiterSpec = LIMITERS[name];
  const built = new Ratelimit({
    redis: getRedis(),
    limiter: Ratelimit[algorithm](limit, window),
    prefix,
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
  });
  limiters.set(name, built);
  return built;
}

type FallbackWindow = `${number} ${keyof typeof WINDOW_UNIT_MS}`;

function windowMs(window: FallbackWindow): number {
  const [amount, unit] = window.split(' ') as [string, keyof typeof WINDOW_UNIT_MS];
  return Number(amount) * WINDOW_UNIT_MS[unit];
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

type ClientWindow = 'ask' | 'askDaily' | 'contact' | 'contactDaily';

function inMemory(name: ClientWindow): LaterWindow {
  const { limit, window } = LIMITERS[name];
  const limiter = createFallbackLimiter({
    limit,
    windowMs: windowMs(window),
    maxKeys: FALLBACK_MAX_KEYS,
    now: () => Date.now(),
  });
  return {
    decide: (identifier) => limiter.limit(identifier),
    spentUntil: async (identifier) => limiter.spentUntil(identifier),
  };
}

function inShared(name: ClientWindow): LaterWindow {
  const { timeoutMs }: LimiterSpec = LIMITERS[name];
  return {
    decide: (identifier) => limiterFor(name).limit(identifier),
    spentUntil: async (identifier) => {
      const { remaining, reset } = await withTimeout(
        () => limiterFor(name).getRemaining(identifier),
        timeoutMs,
      );
      return remaining > 0 ? undefined : reset;
    },
  };
}

async function withLongestWait(
  refusal: LimitResult,
  identifier: RateLimitIdentifier,
  later: LaterWindow,
): Promise<LimitResult> {
  try {
    const until = await later.spentUntil(identifier);
    if (until === undefined || until <= (refusal.reset ?? 0)) return refusal;
    return { ...refusal, reset: until };
  } catch (err) {
    log.error('rate-limit daily window unreadable, reporting the shorter wait', {
      cause: errorName(err),
    });
    return refusal;
  }
}

function inTurn(first: Decide, later: LaterWindow | undefined): Decide {
  if (!later) return first;
  return async (identifier) => {
    const result = await first(identifier);
    if (result.reason === 'timeout') return result;
    if (result.success) return later.decide(identifier);
    if (result.reason === 'cacheBlock') return result;
    return withLongestWait(result, identifier, later);
  };
}

function repeatMarker(): (decide: Decide) => ClientRateLimiter {
  const mark = createRefusalMemory({ maxKeys: FALLBACK_MAX_KEYS, now: () => Date.now() });
  return (decide) => ({
    limit: async (identifier) => mark(identifier, await decide(identifier)),
  });
}

function withFallback(
  name: 'ask' | 'contact',
  daily?: 'askDaily' | 'contactDaily',
): () => ClientRateLimiter {
  const fallback = inTurn(inMemory(name).decide, daily && inMemory(daily));
  const decideAlone = (identifier: RateLimitIdentifier, cause: string): Promise<LimitResult> => {
    log.error('rate-limit shared store unavailable, using in-memory fallback', {
      limiter: name,
      cause,
    });
    return fallback(identifier);
  };
  const marked = repeatMarker();
  const guard = (shared: ReturnType<typeof limiterFor>): ClientRateLimiter => {
    const decide = inTurn((identifier) => shared.limit(identifier), daily && inShared(daily));
    const guarded = marked(async (identifier) => {
      try {
        const result = await decide(identifier);
        if (result.reason !== 'timeout') return result;
      } catch (err) {
        if (isRedisNotConfigured(err)) throw err;
        return decideAlone(identifier, errorName(err));
      }
      return decideAlone(identifier, 'timeout');
    });
    return { ...shared, ...guarded };
  };
  let guarded: ClientRateLimiter | undefined;
  return () => {
    try {
      guarded ??= guard(limiterFor(name));
      return guarded;
    } catch (err) {
      if (isRedisNotConfigured(err)) throw err;
      return marked((identifier) => decideAlone(identifier, errorName(err)));
    }
  };
}

export const getAskLimit = withFallback('ask', 'askDaily');

export const getContactLimit = withFallback('contact', 'contactDaily');

let _unstoredSendAllowance: GlobalRateLimiter | undefined;

export function getUnstoredSendAllowance(): GlobalRateLimiter {
  if (!_unstoredSendAllowance) {
    const memory = createFallbackLimiter({
      limit: UNSTORED_SEND_CAP,
      windowMs: windowMs(UNSTORED_SEND_WINDOW),
      maxKeys: 1,
      now: () => Date.now(),
    });
    _unstoredSendAllowance = { limit: () => memory.limit(UNSTORED_SEND_KEY) };
  }
  return _unstoredSendAllowance;
}

export function getMcpLimit(): ClientRateLimiter {
  return limiterFor('mcp');
}

export function getHealthzLimit(): ClientRateLimiter {
  return limiterFor('healthz');
}

export function getLighthouseLimit(): ClientRateLimiter {
  return limiterFor('lighthouse');
}

export function getCspReportLimit(): ClientRateLimiter {
  return limiterFor('cspReport');
}

export function getErrorLogLimit(): ClientRateLimiter {
  return limiterFor('errorLog');
}

let _errorServerDailyLimit: GlobalRateLimiter | undefined;

export function getErrorServerDailyLimit(): GlobalRateLimiter {
  if (!_errorServerDailyLimit) {
    const shared = limiterFor('errorServerDaily');
    _errorServerDailyLimit = { limit: () => shared.limit(ERROR_SERVER_GLOBAL_KEY) };
  }
  return _errorServerDailyLimit;
}

let _cspCountDailyLimit: GlobalRateLimiter | undefined;

export function getCspCountDailyLimit(): GlobalRateLimiter {
  if (!_cspCountDailyLimit) {
    const shared = limiterFor('cspCountDaily');
    _cspCountDailyLimit = { limit: () => shared.limit(CSP_COUNT_GLOBAL_KEY) };
  }
  return _cspCountDailyLimit;
}

let _errorLogDailyLimit: GlobalRateLimiter | undefined;

export function getErrorLogDailyLimit(): GlobalRateLimiter {
  if (!_errorLogDailyLimit) {
    const shared = limiterFor('errorLogDaily');
    _errorLogDailyLimit = { limit: () => shared.limit(ERROR_LOG_GLOBAL_KEY) };
  }
  return _errorLogDailyLimit;
}

export function getErrorLogIpDailyLimit(): ClientRateLimiter {
  return limiterFor('errorLogIpDaily');
}

export function getVitalsLimit(): ClientRateLimiter {
  return limiterFor('vitals');
}

let _vitalsDailyLimit: GlobalRateLimiter | undefined;

export function getVitalsDailyLimit(): GlobalRateLimiter {
  if (!_vitalsDailyLimit) {
    const shared = limiterFor('vitalsDaily');
    _vitalsDailyLimit = { limit: () => shared.limit(VITALS_GLOBAL_KEY) };
  }
  return _vitalsDailyLimit;
}

export function getVitalsIpDailyLimit(): ClientRateLimiter {
  return limiterFor('vitalsIpDaily');
}

let _vitalsAutomatedDailyLimit: GlobalRateLimiter | undefined;

export function getVitalsAutomatedDailyLimit(): GlobalRateLimiter {
  if (!_vitalsAutomatedDailyLimit) {
    const shared = limiterFor('vitalsAutomatedDaily');
    _vitalsAutomatedDailyLimit = { limit: () => shared.limit(VITALS_GLOBAL_KEY) };
  }
  return _vitalsAutomatedDailyLimit;
}

export function getVitalsAutomatedIpDailyLimit(): ClientRateLimiter {
  return limiterFor('vitalsAutomatedIpDaily');
}

export function getForgetLimit(): ClientRateLimiter {
  return limiterFor('forget');
}
