import { z } from 'zod';

import { localeOfPath, SITE_HTML_LANG } from '@/content/site-locale';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { ERR_KV_TTL_S } from '@/lib/errors/error-report-retention';
import { MAX_MESSAGE_LENGTH, MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import { withoutSecrets } from '@/lib/log/redact';
import { reportOrigin } from '@/lib/log/report-origin';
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

const ERR_KEY_PREFIX = 'err';
const ERR_COUNT_KEY_PREFIX = 'errn';
const ERR_LATEST_KEY_PREFIX = 'errlast';
const ERR_UNTAGGED_KEY_PREFIX = 'erruntag';
const UNTAGGED_MARKER = 1;
const ERR_DAY_INDEX_KEY_PREFIX = 'errday';
const ERR_CAP_KEY_PREFIX = 'errcap';
const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;
const ERR_CAP_TTL_DAYS = 2;
const ERR_CAP_TTL_S = ERR_CAP_TTL_DAYS * SECONDS_PER_DAY;
const KEY_SEPARATOR = ':';
const MAX_STORED_STACK_CHARS = 4096;
const MAX_URL_LENGTH = 2000;
const MAX_TS_LENGTH = 64;
const MAX_RELEASE_LENGTH = 40;
const MAX_USER_AGENT_CHARS = 500;
const MAX_MOTION_LENGTH = 16;
const MAX_DIGEST_LENGTH = 64;
const MAX_VIEWPORT_WIDTH = 100_000;
const RELEASE_PATTERN = /^[A-Za-z0-9._-]+$/;
const UNKNOWN_RELEASE = 'unknown';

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

function redacted(report: ErrorReport): ErrorReport {
  return {
    ...report,
    message: withoutSecrets(report.message),
    ...(report.stack === undefined ? {} : { stack: withoutSecrets(report.stack) }),
    ...(report.url === undefined ? {} : { url: withoutSecrets(report.url) }),
  };
}

function languageOfUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return SITE_HTML_LANG[localeOfPath(new URL(url).pathname)];
  } catch {
    return undefined;
  }
}

async function markCapReached(day: string, requestId: string): Promise<void> {
  const capKey = `${ERR_CAP_KEY_PREFIX}${KEY_SEPARATOR}${day}`;
  try {
    await getRedis().multi().incr(capKey).expire(capKey, ERR_CAP_TTL_S).exec();
  } catch (markErr) {
    log.warn('error-log cap marker failed', { requestId, err: markErr });
  }
}

type ErrorReport = z.infer<typeof ErrorPayload>;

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

function entryOf(body: ErrorReport, userAgent: string | undefined, errId: string) {
  const today = utcDay(new Date());
  const release = body.release ?? UNKNOWN_RELEASE;
  const fingerprint = errorFingerprint(body);
  const keyTail = [release, today, fingerprint].join(KEY_SEPARATOR);
  const lang = languageOfUrl(body.url);
  const origin = reportOrigin({ stack: body.stack, userAgent });

  return {
    key: `${ERR_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    countKey: `${ERR_COUNT_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    latestKey: `${ERR_LATEST_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    untaggedKey: `${ERR_UNTAGGED_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    dayIndexKey: `${ERR_DAY_INDEX_KEY_PREFIX}${KEY_SEPARATOR}${today}`,
    dayIndexMember: [release, fingerprint].join(KEY_SEPARATOR),
    untagged: origin === undefined,
    record: {
      ...body,
      ...(origin === undefined ? {} : { origin }),
      ...(lang === undefined ? {} : { lang }),
      ...(userAgent ? { userAgent } : {}),
      ...(body.stack === undefined ? {} : { stack: body.stack.slice(0, MAX_STORED_STACK_CHARS) }),
      errId,
      capturedAt: new Date().toISOString(),
    },
  };
}

async function writeEntry(entry: ReturnType<typeof entryOf>) {
  const redis = getRedis();
  const serialized = JSON.stringify(entry.record);
  const tx = redis
    .multi()
    .set(entry.key, serialized, { ex: ERR_KV_TTL_S, nx: true })
    .set(entry.latestKey, serialized, { ex: ERR_KV_TTL_S })
    .sadd(entry.dayIndexKey, entry.dayIndexMember)
    .expire(entry.dayIndexKey, ERR_KV_TTL_S);
  if (entry.untagged) tx.set(entry.untaggedKey, UNTAGGED_MARKER, { ex: ERR_KV_TTL_S });
  const [firstWrite] = await tx.exec();
  return { redis, stored: firstWrite as unknown };
}

async function countRepeat(
  redis: ReturnType<typeof getRedis>,
  countKey: string,
  requestId: string,
): Promise<void> {
  try {
    await redis.multi().incr(countKey).expire(countKey, ERR_KV_TTL_S).exec();
  } catch (countErr) {
    log.warn('error-log repeat counter failed, record already stored', {
      requestId,
      err: countErr,
    });
  }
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
    const entry = entryOf(redacted(body), userAgent, errId);

    let written: Awaited<ReturnType<typeof writeEntry>>;
    try {
      written = await writeEntry(entry);
    } catch (kvErr) {
      log.error('error-log KV write failed', { requestId, errId, err: kvErr });
      return err({
        requestId,
        status: HTTP_STATUS.serviceUnavailable,
        code: 'storage_unavailable',
        message: 'storage unavailable',
      });
    }

    if (written.stored === null) await countRepeat(written.redis, entry.countKey, requestId);

    return ok({ requestId });
  },
});

export const POST = handleLog;
