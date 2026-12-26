import 'server-only';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { env } from '@/lib/env';
import { log } from '@/lib/log/log';
import { sendMail } from '@/lib/mail/mail';
import { HOURS_PER_DAY, MS_PER_HOUR, utcDay } from '@/lib/time/time';
import { digestSubject, digestText, OVER_THRESHOLD_COUNT } from './digest-format';
import { type DigestDay, MAX_INDEX_PAGES, markSeen, readDigestDay } from './digest-store';

const MAIL_TIMEOUT_MS = 5_000;
const ERROR_DIGEST_FROM = 'alerts@erikunha.dev';
const MS_PER_DAY = HOURS_PER_DAY * MS_PER_HOUR;

interface DigestSummary {
  day: string;
  fingerprints: number;
  flagged: number;
  mailed: boolean;
  truncated: boolean;
}

export type DigestFailure = 'storage_unavailable' | 'mail_failed';

export type DigestResult =
  { ok: true; summary: DigestSummary; unsent?: true } | { ok: false; failure: DigestFailure };

type Delivery = 'sent' | 'skipped' | 'failed';

const flaggedIn = ({ totals }: DigestDay) =>
  totals.filter((total) => !total.tagged && (total.isNew || total.count >= OVER_THRESHOLD_COUNT));

async function deliverDigest(day: string, read: DigestDay, requestId: string): Promise<Delivery> {
  if (!env.RESEND_API_KEY) {
    log.error('error-digest: RESEND_API_KEY not set, skipping the digest mail', { requestId });
    return 'skipped';
  }
  try {
    const flagged = flaggedIn(read);
    const { error: sendError } = await sendMail({
      from: ERROR_DIGEST_FROM,
      to: EMAIL_ADDRESS,
      subject: digestSubject(day, flagged.length),
      text: digestText(day, flagged, {
        taggedCount: read.totals.filter((total) => total.tagged).length,
        cappedSources: read.cappedSources,
        truncatedAfterPages: read.truncated ? MAX_INDEX_PAGES : undefined,
      }),
      idempotencyKey: `error-digest-${day}`,
      timeoutMs: MAIL_TIMEOUT_MS,
    });
    if (sendError) throw sendError;
    return 'sent';
  } catch (mailErr) {
    log.error('error-digest mail failed', { requestId, err: mailErr });
    return 'failed';
  }
}

async function markReported(day: string, read: DigestDay, requestId: string): Promise<void> {
  if (read.truncated || !read.totals.some(({ tagged }) => !tagged)) return;
  try {
    await markSeen(read.totals, day);
  } catch (markErr) {
    log.error('error-digest could not mark fingerprints as seen', { requestId, err: markErr });
  }
}

export async function runErrorDigest(requestId: string): Promise<DigestResult> {
  const day = utcDay(new Date(Date.now() - MS_PER_DAY));

  let read: DigestDay;
  try {
    read = await readDigestDay(day);
  } catch (readErr) {
    log.error('error-digest could not read the error records', { requestId, err: readErr });
    return { ok: false, failure: 'storage_unavailable' };
  }

  const flaggedCount = flaggedIn(read).length;
  const summary: DigestSummary = {
    day,
    fingerprints: read.totals.length,
    flagged: flaggedCount,
    mailed: false,
    truncated: read.truncated,
  };
  if (read.truncated) {
    log.warn('error-digest day index hit the page cap, skipping the seen markers', {
      requestId,
      day,
      maxPages: MAX_INDEX_PAGES,
    });
  }

  if (flaggedCount > 0 || read.cappedSources.length > 0) {
    const delivery = await deliverDigest(day, read, requestId);
    if (delivery === 'failed') return { ok: false, failure: 'mail_failed' };
    if (delivery === 'skipped') return { ok: true, summary, unsent: true };
    summary.mailed = true;
  }

  await markReported(day, read, requestId);

  log.info('error-digest completed', { requestId, ...summary });
  return { ok: true, summary };
}
