import 'server-only';

import { localeOfPath, SITE_HTML_LANG } from '@/content/site-locale';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { ERR_KV_TTL_S } from '@/lib/errors/error-report-retention';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { withoutSecrets } from '@/lib/log/redact';
import { reportOrigin } from '@/lib/log/report-origin';
import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, SECONDS_PER_HOUR } from '@/lib/time/time';

export const SERVER_FINGERPRINT_PREFIX = 'srv-';

const ERR_KEY_PREFIX = 'err';
const ERR_COUNT_KEY_PREFIX = 'errn';
const ERR_LATEST_KEY_PREFIX = 'errlast';
const ERR_UNTAGGED_KEY_PREFIX = 'erruntag';
const UNTAGGED_MARKER = 1;
const ERR_CAP_TTL_DAYS = 2;
const ERR_CAP_TTL_S = ERR_CAP_TTL_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;
const ERR_DAY_INDEX_KEY_PREFIX = 'errday';
const KEY_SEPARATOR = ':';
const MAX_STORED_STACK_CHARS = 4096;
const UNKNOWN_RELEASE = 'unknown';
const SERVER_MESSAGE_TAG = '[server]';
const UNSAFE_NAME = 'Error';
const LINE_SEPARATOR = '\n';
const SAFE_ERROR_NAME = /^[A-Za-z][\w.]{0,63}$/;
const SAFE_DIGEST = /^[\w@-]{1,64}$/;
const SERVER_FRAME_PATTERN = /^\s*at .*(?::\d+:\d+\)?|\((?:<anonymous>|native)\))$/;
const QUERY_PATTERN = /\?[^\s):]*/g;

export type ErrorReport = {
  level: 'error' | 'warn';
  message: string;
  stack?: string | undefined;
  url?: string | undefined;
  ts?: string | undefined;
  release?: string | undefined;
  motion?: string | undefined;
  vw?: number | undefined;
  digest?: string | undefined;
};

export type ErrorSource = 'client' | 'server';

const ERR_CAP_KEY_PREFIXES: Record<ErrorSource, string> = {
  client: 'errcap',
  server: 'errcapsrv',
};

export function errorCapKey(source: ErrorSource, day: string): string {
  return `${ERR_CAP_KEY_PREFIXES[source]}${KEY_SEPARATOR}${day}`;
}

const markedCapKeys = new Set<string>();

export async function markCapReached(
  source: ErrorSource,
  day: string,
  requestId: string,
): Promise<void> {
  const capKey = errorCapKey(source, day);
  if (markedCapKeys.has(capKey)) return;
  markedCapKeys.add(capKey);
  try {
    await getRedis().multi().incr(capKey).expire(capKey, ERR_CAP_TTL_S).exec();
  } catch (markErr) {
    markedCapKeys.delete(capKey);
    log.warn('error-log cap marker failed', { requestId, err: markErr });
  }
}

type ReportMeta = {
  source: ErrorSource;
  errId: string;
  requestId: string;
  day: string;
  userAgent?: string | undefined;
};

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

function clientContext(report: ErrorReport, userAgent: string | undefined) {
  const origin = reportOrigin({ stack: report.stack, userAgent });
  const lang = languageOfUrl(report.url);
  return {
    ...(origin === undefined ? {} : { origin }),
    ...(lang === undefined ? {} : { lang }),
    ...(userAgent ? { userAgent } : {}),
  };
}

function entryOf(report: ErrorReport, { source, errId, day, userAgent }: ReportMeta) {
  const release = report.release ?? UNKNOWN_RELEASE;
  const fromServer = source === 'server';
  const fingerprint = `${fromServer ? SERVER_FINGERPRINT_PREFIX : ''}${errorFingerprint(report)}`;
  const keyTail = [release, day, fingerprint].join(KEY_SEPARATOR);
  const context = fromServer ? {} : clientContext(report, userAgent);

  return {
    key: `${ERR_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    countKey: `${ERR_COUNT_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    latestKey: `${ERR_LATEST_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    untaggedKey: `${ERR_UNTAGGED_KEY_PREFIX}${KEY_SEPARATOR}${keyTail}`,
    dayIndexKey: `${ERR_DAY_INDEX_KEY_PREFIX}${KEY_SEPARATOR}${day}`,
    dayIndexMember: [release, fingerprint].join(KEY_SEPARATOR),
    untagged: !('origin' in context),
    record: {
      ...report,
      ...context,
      ...(report.stack === undefined
        ? {}
        : { stack: report.stack.slice(0, MAX_STORED_STACK_CHARS) }),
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

export async function storeErrorReport(report: ErrorReport, meta: ReportMeta): Promise<void> {
  const entry = entryOf(redacted(report), meta);
  const written = await writeEntry(entry);
  if (written.stored === null) await countRepeat(written.redis, entry.countKey, meta.requestId);
}

function framesOf(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined;
  const frames = error.stack
    .replace(error.message, '')
    .split(LINE_SEPARATOR)
    .filter((line) => SERVER_FRAME_PATTERN.test(line))
    .map((line) => line.replace(QUERY_PATTERN, ''));
  return frames.length ? frames.join(LINE_SEPARATOR) : undefined;
}

export function serverErrorReport(
  error: unknown,
  routePath: string,
  digest: string | undefined,
): ErrorReport {
  const { name } = describeError(error);
  const stack = framesOf(error);
  // biome-ignore lint/style/noProcessEnv: next.config.ts inlines RELEASE at build, which needs the literal process.env.RELEASE
  const release = process.env.RELEASE;
  return {
    level: 'error',
    message: `${SERVER_MESSAGE_TAG} ${SAFE_ERROR_NAME.test(name) ? name : UNSAFE_NAME} ${routePath}`,
    ...(stack === undefined ? {} : { stack }),
    ...(release ? { release } : {}),
    ...(digest !== undefined && SAFE_DIGEST.test(digest) ? { digest } : {}),
  };
}
