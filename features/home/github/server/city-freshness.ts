import 'server-only';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { CITY_SNAPSHOT_KEY } from '@/features/home/github/model/city-record';
import { env } from '@/lib/env';
import { SSR_REDIS_TIMEOUT_MS, withTimeout } from '@/lib/http/with-timeout';
import { log } from '@/lib/log/log';
import { sendMail } from '@/lib/mail/mail';
import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, MS_PER_HOUR, utcDay } from '@/lib/time/time';
import { committedEdition, publishedDay } from './city-source';

const STALE_AFTER_HOURS = 36;
const DAY_STARTS = 'T00:00:00-03:00';
const ALERT_FROM = 'alerts@erikunha.dev';
const MAIL_TIMEOUT_MS = 5_000;
const NEEDED_MS = SSR_REDIS_TIMEOUT_MS + MAIL_TIMEOUT_MS;
const WHAT_TO_DO = 'Open GitHub City Refresh in the Actions tab, then run it by hand.';

export type CityFreshness = 'fresh' | 'unknown' | 'skipped' | 'mailed' | 'unsent' | 'mail_failed';

const isStale = (until: string, now: number): boolean => {
  const dayEnded = Date.parse(`${until}${DAY_STARTS}`) + HOURS_PER_DAY * MS_PER_HOUR;
  return now - dayEnded > STALE_AFTER_HOURS * MS_PER_HOUR;
};

async function mail(found: string, requestId: string): Promise<CityFreshness> {
  if (!env.RESEND_API_KEY) {
    log.error('city snapshot alert not sent, RESEND_API_KEY is not set', { requestId, found });
    return 'unsent';
  }
  try {
    const { error } = await sendMail({
      from: ALERT_FROM,
      to: EMAIL_ADDRESS,
      subject: '[portfolio] the city snapshot is stale',
      text: `${found} ${WHAT_TO_DO}`,
      idempotencyKey: `city-stale-${utcDay(new Date())}`,
      timeoutMs: MAIL_TIMEOUT_MS,
    });
    if (error) throw error;
    return 'mailed';
  } catch (err) {
    log.error('city snapshot alert mail failed', { requestId, err });
    return 'mail_failed';
  }
}

export async function reportStaleCity(
  requestId: string,
  timeLeftMs: number,
): Promise<CityFreshness> {
  if (timeLeftMs < NEEDED_MS) {
    log.warn('city snapshot age not checked, the run has no time left', { requestId, timeLeftMs });
    return 'skipped';
  }
  let stored: unknown;
  try {
    stored = await withTimeout(() => getRedis().get(CITY_SNAPSHOT_KEY));
  } catch (err) {
    log.info('city snapshot age is unknown, the key cannot be read', { requestId, err });
    return 'unknown';
  }
  const hasSnapshot = stored !== null;
  const now = Date.now();
  const until = hasSnapshot
    ? publishedDay((stored as { current?: unknown }).current, now)
    : committedEdition.file.until;
  if (!until) return mail('The published city snapshot cannot be read.', requestId);
  if (!isStale(until, now)) return 'fresh';
  const found = hasSnapshot
    ? `The published city snapshot ends on ${until}.`
    : `No city snapshot is published, and the committed one ends on ${until}.`;
  return mail(found, requestId);
}
