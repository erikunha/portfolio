import { type Duration, Ratelimit } from '@upstash/ratelimit';
import { FORGET_WINDOW, FORGET_WINDOW_REQUESTS } from '@/lib/rate-limit/forget-limits';
import { getRedis } from '@/lib/redis/redis';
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

export function getAskLimit(): ClientRateLimiter {
  return limiterFor('ask');
}

export function getContactLimit(): ClientRateLimiter {
  return limiterFor('contact');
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
