import { cacheLife, cacheTag } from 'next/cache';
import { type Measured, measured } from '@/content/measured';
import type { SiteLocale } from '@/content/site-locale';
import { type AskMetrics, getAskMetrics } from '@/features/ask/server/metrics';
import { ASK_METRICS_CACHE_TAG } from '@/features/measured/server/measured-cache-tags';
import { ReadTimeoutError } from '@/lib/http/with-timeout';

export const ASK_FAILURE = { timeout: 'timeout', unreadable: 'unreadable' } as const;
export type AskFailure = (typeof ASK_FAILURE)[keyof typeof ASK_FAILURE];

const askFailureOf = (error: unknown): AskFailure =>
  error instanceof ReadTimeoutError ? ASK_FAILURE.timeout : ASK_FAILURE.unreadable;

export const askCacheProfile = (metrics: AskMetrics | null) =>
  metrics === null ? 'minutes' : 'days';

export async function readAskMetrics(): Promise<{
  metrics: AskMetrics | null;
  failure?: AskFailure;
}> {
  'use cache';
  cacheTag(ASK_METRICS_CACHE_TAG);
  try {
    const metrics = await getAskMetrics();
    cacheLife(askCacheProfile(metrics));
    return { metrics };
  } catch (error) {
    cacheLife('minutes');
    return { metrics: null, failure: askFailureOf(error) };
  }
}

export const percent = (content: Measured) => (rate: number) =>
  `${Math.round(rate * content.format.percentScale)}${content.ask.percentUnit}`;

export function measuredRates(locale: SiteLocale, metrics: AskMetrics | null) {
  if (!metrics) return null;
  const format = percent(measured[locale]);
  return {
    passRate: format(metrics.evalPassRate),
    refusalRate: format(metrics.jailbreakResistance),
  };
}
