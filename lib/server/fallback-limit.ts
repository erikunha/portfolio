import 'server-only';

import type { ClientRateLimiter, LimitResult } from '@/lib/rate-limit/rate-limit';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';

export type FallbackLimiterOptions = {
  limit: number;
  windowMs: number;
  maxKeys: number;
  now: () => number;
};

function keepRecent<V>(
  map: Map<RateLimitIdentifier, V>,
  key: RateLimitIdentifier,
  value: V,
  maxKeys: number,
): void {
  map.delete(key);
  if (map.size >= maxKeys) {
    const [leastRecent] = map.keys();
    if (leastRecent !== undefined) map.delete(leastRecent);
  }
  map.set(key, value);
}

export function createRefusalMemory({
  maxKeys,
  now,
}: Pick<FallbackLimiterOptions, 'maxKeys' | 'now'>) {
  const refusedUntil = new Map<RateLimitIdentifier, number>();
  return (identifier: RateLimitIdentifier, result: LimitResult): LimitResult => {
    if (result.success || result.reset === undefined) return result;
    const known = refusedUntil.get(identifier) ?? 0;
    if (known > now()) {
      const reset = result.reason === 'cacheBlock' ? Math.max(known, result.reset) : result.reset;
      return { ...result, reset, repeat: true };
    }
    keepRecent(refusedUntil, identifier, result.reset, maxKeys);
    return result;
  };
}

export type FallbackLimiter = ClientRateLimiter & {
  spentUntil(identifier: RateLimitIdentifier): number | undefined;
};

export function createFallbackLimiter({
  limit: maxRequests,
  windowMs,
  maxKeys,
  now,
}: FallbackLimiterOptions): FallbackLimiter {
  const acceptedByKey = new Map<RateLimitIdentifier, number[]>();
  const stillCounted = (identifier: RateLimitIdentifier, at: number) =>
    (acceptedByKey.get(identifier) ?? []).filter((t) => at - t < windowMs);
  return {
    spentUntil(identifier) {
      const at = now();
      const accepted = stillCounted(identifier, at);
      return accepted.length < maxRequests ? undefined : (accepted[0] ?? at) + windowMs;
    },
    async limit(identifier) {
      const at = now();
      const accepted = stillCounted(identifier, at);
      const success = accepted.length < maxRequests;
      if (success) accepted.push(at);
      keepRecent(acceptedByKey, identifier, accepted, maxKeys);
      return { success, reset: (accepted[0] ?? at) + windowMs };
    },
  };
}
