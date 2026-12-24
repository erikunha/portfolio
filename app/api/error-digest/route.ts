import type { NextRequest } from 'next/server';
import { type DigestFailure, runErrorDigest } from '@/features/errors/server/digest-service';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { requireCron } from '@/lib/server/cron-auth';
import { JOB, recordJobRun } from '@/lib/server/job-runs';
import { err, ok } from '@/lib/server/route';

const FAILURE_RESPONSES: Record<DigestFailure, { status: number; message: string }> = {
  storage_unavailable: {
    status: HTTP_STATUS.serviceUnavailable,
    message: 'storage unavailable',
  },
  mail_failed: { status: HTTP_STATUS.badGateway, message: 'digest mail failed' },
};

export const maxDuration = 60;

export async function GET(req: NextRequest): Promise<Response> {
  const denied = requireCron(req);
  if (denied) return denied;

  const requestId = crypto.randomUUID();
  const result = await runErrorDigest(requestId);
  if (!result.ok) {
    return err({ requestId, code: result.failure, ...FAILURE_RESPONSES[result.failure] });
  }
  if (!result.unsent) await recordJobRun(JOB.errorDigest);
  return ok({ requestId, data: result.summary });
}
