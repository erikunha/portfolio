import type { NextRequest } from 'next/server';
import { sendContactMessage } from '@/features/contact/server/delivery';
import {
  dropOrphanContact,
  getContactFailures,
  getContactMessage,
  getContactQueuedAt,
  getPendingContactIds,
  giveUpContact,
  recordContactFailure,
  removePendingContact,
} from '@/features/contact/server/outbox';
import { retryPendingContacts } from '@/features/contact/server/retry';
import { log } from '@/lib/log/log';
import { requireCron } from '@/lib/server/cron-auth';
import { JOB, recordJobRun } from '@/lib/server/job-runs';
import { ok } from '@/lib/server/route';

export const maxDuration = 60;

export async function GET(req: NextRequest): Promise<Response> {
  const denied = requireCron(req);
  if (denied) return denied;

  const requestId = crypto.randomUUID();
  const counts = await retryPendingContacts(Date.now, {
    requestId,
    getPendingIds: getPendingContactIds,
    getQueuedAt: getContactQueuedAt,
    getMessage: getContactMessage,
    getFailures: getContactFailures,
    recordFailure: recordContactFailure,
    giveUp: giveUpContact,
    dropOrphan: dropOrphanContact,
    removePending: removePendingContact,
    deliver: sendContactMessage,
    log,
  });
  await recordJobRun(JOB.contactRetry);

  return ok({ requestId, data: counts });
}
