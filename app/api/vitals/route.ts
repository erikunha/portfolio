import { countExcludedLoad, storeVitals } from '@/features/measured/server/store';
import { toVitalRecords } from '@/features/measured/wire/records';
import { VITALS_MAX_BODY_BYTES, VitalsBeacon } from '@/features/measured/wire/schema';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import {
  type ClientRateLimiter,
  type GlobalRateLimiter,
  getVitalsAutomatedDailyLimit,
  getVitalsAutomatedIpDailyLimit,
  getVitalsDailyLimit,
  getVitalsIpDailyLimit,
  getVitalsLimit,
} from '@/lib/rate-limit/rate-limit';
import { getRedis, hasRedisCredentials } from '@/lib/redis/redis';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { defineHandler, err, ok } from '@/lib/server/route';

interface DailyCaps {
  perIp: () => ClientRateLimiter;
  global: () => GlobalRateLimiter;
  subject: string;
}

const HUMAN_CAPS: DailyCaps = {
  perIp: () => getVitalsIpDailyLimit(),
  global: () => getVitalsDailyLimit(),
  subject: 'record',
};

const AUTOMATED_CAPS: DailyCaps = {
  perIp: () => getVitalsAutomatedIpDailyLimit(),
  global: () => getVitalsAutomatedDailyLimit(),
  subject: 'automated load count',
};

async function underDailyCaps(
  caps: DailyCaps,
  ipHash: RateLimitIdentifier,
  requestId: string,
): Promise<boolean> {
  try {
    const { success } = await caps.perIp().limit(ipHash);
    if (!success) {
      log.warn(`vitals per-IP daily cap reached, dropping ${caps.subject}`, { requestId });
      return false;
    }
  } catch (capErr) {
    log.warn('vitals per-IP daily cap unavailable, recording anyway', { requestId, err: capErr });
  }
  try {
    const { success } = await caps.global().limit();
    if (!success) {
      log.warn(`vitals daily cap reached, dropping ${caps.subject}`, { requestId });
      return false;
    }
  } catch (capErr) {
    log.warn('vitals daily cap unavailable, recording anyway', { requestId, err: capErr });
  }
  return true;
}

export const POST = defineHandler({
  acceptsBeacons: true,
  schema: VitalsBeacon,
  maxBodyBytes: VITALS_MAX_BODY_BYTES,
  rateLimit: getVitalsLimit,
  rateLimitErrorMessage: 'too many vitals reports',
  async handler({ body, ipHash, requestId }) {
    if (!hasRedisCredentials()) return ok({ requestId });
    const automated = 'automated' in body;
    if (!(await underDailyCaps(automated ? AUTOMATED_CAPS : HUMAN_CAPS, ipHash, requestId))) {
      return ok({ requestId });
    }
    if (automated) {
      try {
        await countExcludedLoad(getRedis(), new Date());
      } catch (kvErr) {
        log.error('vitals automated load count failed', { requestId, err: kvErr });
      }
      return ok({ requestId });
    }
    try {
      await storeVitals(getRedis(), toVitalRecords(body), new Date(), body.firstOfView === true);
    } catch (kvErr) {
      log.error('vitals KV write failed', { requestId, err: kvErr });
      return err({
        requestId,
        status: HTTP_STATUS.serviceUnavailable,
        code: 'storage_unavailable',
        message: 'storage unavailable',
      });
    }
    return ok({ requestId });
  },
});
