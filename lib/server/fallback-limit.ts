import 'server-only';

import type { ClientRateLimiter } from '@/lib/rate-limit/rate-limit';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';

export type FallbackLimiterOptions = {
  limit: number;
  windowMs: number;
  maxKeys: number;
  now: () => number;
};

export function createFallbackLimiter({
  limit: maxRequests,
  windowMs,
  maxKeys,
  now,
}: FallbackLimiterOptions): ClientRateLimiter {
  const acceptedByKey = new Map<RateLimitIdentifier, number[]>();
  return {
    async limit(identifier) {
      const at = now();
      const accepted = (acceptedByKey.get(identifier) ?? []).filter((t) => at - t < windowMs);
      const success = accepted.length < maxRequests;
      if (success) accepted.push(at);
      acceptedByKey.delete(identifier);
      if (acceptedByKey.size >= maxKeys) {
        const [leastRecent] = acceptedByKey.keys();
        if (leastRecent !== undefined) acceptedByKey.delete(leastRecent);
      }
      acceptedByKey.set(identifier, accepted);
      return { success, reset: (accepted[0] ?? at) + windowMs };
    },
  };
}
