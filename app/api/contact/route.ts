import { type ContactContent, contactContent } from '@/content/contact';
import { CONTACT_DELIVERY_CODE, CONTACT_ERROR_CODE } from '@/content/contact-rules';
import { SITE_LOCALES, type SiteLocale } from '@/content/site-locale';
import { ContactSchema, isHoneypotTripped } from '@/features/contact/model/validation';
import { sendContactMessage } from '@/features/contact/server/delivery';
import { contactMessageId } from '@/features/contact/server/message-id';
import {
  discardContactMessageUnlessPending,
  enqueueContact,
  removePendingContact,
  requeuePendingContact,
  saveContactMessage,
} from '@/features/contact/server/outbox';
import {
  CONTACT_REQUEST_BUDGET_MS,
  type SubmitOutcome,
  submitContact,
} from '@/features/contact/server/submit';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import { getContactLimit, getUnstoredSendAllowance } from '@/lib/rate-limit/rate-limit';
import { localeFromRequest } from '@/lib/server/request-locale';
import { defineHandler, err, ok } from '@/lib/server/route';

const MAX_CONTACT_BODY_BYTES = 16_384;

function outcomeResponse(outcome: SubmitOutcome, ref: string, copy: ContactContent): Response {
  switch (outcome) {
    case 'sent':
      return ok({ requestId: ref });
    case 'storage_failed':
      return err({
        requestId: ref,
        status: HTTP_STATUS.badGateway,
        code: CONTACT_ERROR_CODE.STORAGE_UNAVAILABLE,
        message: copy.errors.storageUnavailable,
      });
    case 'outbox_failed':
      return err({
        requestId: ref,
        status: HTTP_STATUS.badGateway,
        code: CONTACT_ERROR_CODE.DELIVERY_UNAVAILABLE,
        message: copy.errors.retryUnavailable,
      });
    case 'queued':
      return err({
        requestId: ref,
        status: HTTP_STATUS.accepted,
        code: CONTACT_DELIVERY_CODE.QUEUED,
        message: copy.queued.message,
      });
  }
}

const handleContact = defineHandler({
  schema: ContactSchema,
  maxBodyBytes: MAX_CONTACT_BODY_BYTES,
  rateLimit: getContactLimit,
  rateLimitErrorMessage: Object.fromEntries(
    SITE_LOCALES.map((locale) => [locale, contactContent[locale].errors.rateLimited]),
  ) as Record<SiteLocale, string>,
  async handler({ body, receivedAtMs, requestId, req }) {
    const copy = contactContent[localeFromRequest(req)];
    if (isHoneypotTripped(body)) {
      log.warn('contact honeypot tripped', { requestId });
      return err({
        requestId,
        status: HTTP_STATUS.badRequest,
        code: 'rejected',
        message: 'request rejected',
      });
    }

    const { name, email, message } = body;

    const msgId = contactMessageId(name, email, message);

    const outcome = await submitContact(
      {
        msgId,
        requestId,
        name,
        email,
        message,
        deadlineMs: receivedAtMs + CONTACT_REQUEST_BUDGET_MS,
      },
      {
        saveMessage: saveContactMessage,
        discardUnlessPending: discardContactMessageUnlessPending,
        enqueue: enqueueContact,
        requeueIfPending: requeuePendingContact,
        clearPending: removePendingContact,
        deliver: sendContactMessage,
        now: Date.now,
        allowUnstoredSend: async () => (await getUnstoredSendAllowance().limit()).success,
        log,
      },
    );

    log.info('contact message answered', { requestId, msgId, outcome });

    return outcomeResponse(outcome, msgId, copy);
  },
});

export const POST = handleContact;
