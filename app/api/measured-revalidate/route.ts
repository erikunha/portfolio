import { revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { HTTP_STATUS } from '@/lib/http-status';
import { log } from '@/lib/log';
import { ASK_METRICS_CACHE_TAG, PSI_SCORES_CACHE_TAG } from '@/lib/measured-cache-tags';
import { requireCron } from '@/lib/server/cron-auth';
import { err, ok } from '@/lib/server/route';

const REVALIDATE_PROFILE = 'max';

const TARGET_TAGS = {
  ask: [ASK_METRICS_CACHE_TAG],
  psi: [PSI_SCORES_CACHE_TAG],
  all: [ASK_METRICS_CACHE_TAG, PSI_SCORES_CACHE_TAG],
} as const;

const targetSchema = z.enum(['ask', 'psi', 'all']);

// Expires the cached Measured data of the static home so the next visit re-reads Redis. It reads
// nothing and writes nothing: the owner runs `psi-refresh` or the ask eval first, then this.
export async function POST(req: NextRequest): Promise<Response> {
  const denied = requireCron(req);
  if (denied) return denied;

  const requestId = crypto.randomUUID();
  const values = new URL(req.url).searchParams.getAll('target');
  const parsed = targetSchema.safeParse(values.length === 1 ? values[0] : undefined);
  if (!parsed.success) {
    return err({
      requestId,
      status: HTTP_STATUS.badRequest,
      code: 'validation_failed',
      message: 'target must be one of ask, psi, all',
    });
  }

  const target = parsed.data;
  const tags = TARGET_TAGS[target];
  for (const tag of tags) revalidateTag(tag, REVALIDATE_PROFILE);

  log.info('measured-revalidate completed', { requestId, target });
  return ok({ requestId, data: { target, tags } });
}
