import { z } from 'zod';

import { storeErrorReport } from '@/features/errors/server/error-store';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import {
  getErrorLogDailyLimit,
  getErrorLogIpDailyLimit,
  getErrorLogLimit,
} from '@/lib/rate-limit/rate-limit';
import { getRedis } from '@/lib/redis/redis';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { defineHandler, err, ok } from '@/lib/server/route';
import { HOURS_PER_DAY, SECONDS_PER_HOUR, utcDay } from '@/lib/time/time';

const SMOKE_PREFIX = '[smoke]';
const MAX_LOG_BODY_BYTES = 32_768;

const ERR_CAP_KEY_PREFIX = 'errcap';
const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;
const ERR_CAP_TTL_DAYS = 2;
const ERR_CAP_TTL_S = ERR_CAP_TTL_DAYS * SECONDS_PER_DAY;
const KEY_SEPARATOR = ':';
const MAX_MESSAGE_LENGTH = 2000;
const MAX_STACK_LENGTH = 16000;
const MAX_URL_LENGTH = 2000;
const MAX_TS_LENGTH = 64;
const MAX_RELEASE_LENGTH = 40;
const MAX_USER_AGENT_CHARS = 500;
const MAX_MOTION_LENGTH = 16;
const MAX_DIGEST_LENGTH = 64;
const MAX_VIEWPORT_WIDTH = 100_000;
const RELEASE_PATTERN = /^[A-Za-z0-9._-]+$/;

const ErrorPayload = z.object({
  level: z.enum(['error', 'warn']),
  message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
  stack: z.string().max(MAX_STACK_LENGTH).optional(),
  url: z.string().max(MAX_URL_LENGTH).optional(),
  ts: z.string().max(MAX_TS_LENGTH).optional(),
  release: z.string().max(MAX_RELEASE_LENGTH).regex(RELEASE_PATTERN).optional().catch(undefined),
  motion: z.string().max(MAX_MOTION_LENGTH).optional().catch(undefined),
  vw: z.number().int().min(0).max(MAX_VIEWPORT_WIDTH).optional(),
  digest: z.string().max(MAX_DIGEST_LENGTH).optional().catch(undefined),
});

async function markCapReached(day: string, requestId: string): Promise<void> {
  const capKey = `${ERR_CAP_KEY_PREFIX}${KEY_SEPARATOR}${day}`;
  try {
    await getRedis().multi().incr(capKey).expire(capKey, ERR_CAP_TTL_S).exec();
  } catch (markErr) {
    log.warn('error-log cap marker failed', { requestId, err: markErr });
  }
}

async function isOverIpDailyCap(ipHash: RateLimitIdentifier, requestId: string): Promise<boolean> {
  try {
    const { success: underIpDailyCap } = await getErrorLogIpDailyLimit().limit(ipHash);
    if (!underIpDailyCap) {
      log.warn('error-log per-IP daily cap reached, dropping record', { requestId });
      return true;
    }
  } catch (capErr) {
    log.warn('error-log per-IP daily cap unavailable, recording anyway', {
      requestId,
      err: capErr,
    });
  }
  return false;
}

async function isOverSharedDailyCap(requestId: string): Promise<boolean> {
  try {
    const { success: underDailyCap } = await getErrorLogDailyLimit().limit();
    if (!underDailyCap) {
      log.warn('error-log daily cap reached, dropping record', { requestId });
      await markCapReached(utcDay(new Date()), requestId);
      return true;
    }
  } catch (capErr) {
    log.warn('error-log daily cap unavailable, recording anyway', { requestId, err: capErr });
  }
  return false;
}

const handleLog = defineHandler({
  acceptsBeacons: true,
  schema: ErrorPayload,
  maxBodyBytes: MAX_LOG_BODY_BYTES,
  rateLimit: getErrorLogLimit,
  rateLimitErrorMessage: 'too many error reports',
  async handler({ body, ipHash, req, requestId }) {
    if (body.message.toLowerCase().startsWith(SMOKE_PREFIX)) {
      return ok({ requestId });
    }
    if (await isOverIpDailyCap(ipHash, requestId)) return ok({ requestId });
    if (await isOverSharedDailyCap(requestId)) return ok({ requestId });

    const errId = crypto.randomUUID();
    const userAgent = req.headers.get('user-agent')?.slice(0, MAX_USER_AGENT_CHARS);
    try {
      await storeErrorReport(body, { source: 'client', errId, requestId, userAgent });
    } catch (kvErr) {
      log.error('error-log KV write failed', { requestId, errId, err: kvErr });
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

export const POST = handleLog;
