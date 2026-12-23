import { type Duration, Ratelimit } from '@upstash/ratelimit';
import { log } from '@/lib/log/log';
import { FORGET_WINDOW, FORGET_WINDOW_REQUESTS } from '@/lib/rate-limit/forget-limits';
import { getRedis, isRedisNotConfigured } from '@/lib/redis/redis';
import { createFallbackLimiter } from '@/lib/server/fallback-limit';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';

type LimitResult = { success: boolean; reset?: number };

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
};

const ERROR_LOG_DAILY_CAP = 500;
const ERROR_LOG_IP_DAILY_CAP = 50;
const ERROR_LOG_GLOBAL_KEY = 'global';
const VITALS_DAILY_CAP = 20_000;
const VITALS_IP_DAILY_CAP = 40;
const VITALS_GLOBAL_KEY = 'global';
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
  ask: { algorithm: 'slidingWindow', limit: 8, window: '1 h', prefix: 'rl:ask' },
  contact: { algorithm: 'slidingWindow', limit: 3, window: '10 m', prefix: 'rl:contact' },
  mcp: { algorithm: 'slidingWindow', limit: 60, window: '1 m', prefix: 'rl:mcp' },
  healthz: { algorithm: 'slidingWindow', limit: 120, window: '1 m', prefix: 'rl:healthz' },
  lighthouse: { algorithm: 'slidingWindow', limit: 30, window: '1 m', prefix: 'rl:lighthouse' },
  cspReport: { algorithm: 'slidingWindow', limit: 60, window: '1 m', prefix: 'rl:csp-report' },
  errorLog: { algorithm: 'slidingWindow', limit: 10, window: '1 m', prefix: 'rl:errlog' },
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
  const { algorithm, limit, window, prefix } = LIMITERS[name];
  const built = new Ratelimit({
    redis: getRedis(),
    limiter: Ratelimit[algorithm](limit, window),
    prefix,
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

function withFallback(name: 'ask' | 'contact'): () => ClientRateLimiter {
  const { limit, window } = LIMITERS[name];
  const fallback = createFallbackLimiter({
    limit,
    windowMs: windowMs(window),
    maxKeys: FALLBACK_MAX_KEYS,
    now: () => Date.now(),
  });
  const decideAlone = (identifier: RateLimitIdentifier, cause: string): Promise<LimitResult> => {
    log.error('rate-limit shared store unavailable, using in-memory fallback', {
      limiter: name,
      cause,
    });
    return fallback.limit(identifier);
  };
  const guard = (shared: ReturnType<typeof limiterFor>): ClientRateLimiter => ({
    ...shared,
    async limit(identifier) {
      try {
        const result = await shared.limit(identifier);
        if (result.reason !== 'timeout') return result;
      } catch (err) {
        if (isRedisNotConfigured(err)) throw err;
        return decideAlone(identifier, errorName(err));
      }
      return decideAlone(identifier, 'timeout');
    },
  });
  let guarded: ClientRateLimiter | undefined;
  return () => {
    try {
      guarded ??= guard(limiterFor(name));
      return guarded;
    } catch (err) {
      if (isRedisNotConfigured(err)) throw err;
      return { limit: (identifier) => decideAlone(identifier, errorName(err)) };
    }
  };
}

export const getAskLimit = withFallback('ask');

export const getContactLimit = withFallback('contact');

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
