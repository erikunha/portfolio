import { describe, expect, it } from 'vitest';

const LIMITER_EXPORTS = [
  'getAskLimit',
  'getContactLimit',
  'getCspCountDailyLimit',
  'getCspReportLimit',
  'getErrorLogDailyLimit',
  'getErrorLogIpDailyLimit',
  'getErrorLogLimit',
  'getErrorServerDailyLimit',
  'getForgetLimit',
  'getHealthzLimit',
  'getLighthouseLimit',
  'getMcpLimit',
  'getUnstoredSendAllowance',
  'getVitalsAutomatedDailyLimit',
  'getVitalsAutomatedIpDailyLimit',
  'getVitalsDailyLimit',
  'getVitalsIpDailyLimit',
  'getVitalsLimit',
];

describe('lib/rate-limit runtime exports', () => {
  it('exports only the limiter getters, never budget, dedup, eval store, Redis or client IP names', async () => {
    const rateLimit = await import('@/lib/rate-limit/rate-limit');
    expect(Object.keys(rateLimit).sort()).toEqual(LIMITER_EXPORTS);
  });
});
