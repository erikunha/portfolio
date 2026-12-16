import { describe, expect, it } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { CONTACT_MAX_RETRY_AGE_MS } from '@/features/contact/server/outbox';

const MS_PER_HOUR = 3_600_000;
const WINDOW_HOURS = CONTACT_MAX_RETRY_AGE_MS / MS_PER_HOUR;

const QUEUED = {
  [SITE_LOCALE.en]: {
    title: '~ saved, delivery pending',
    message: `Message saved. Delivery is pending. Automatic retries are limited to the first ${WINDOW_HOURS} hours.`,
  },
  [SITE_LOCALE.pt]: {
    title: '~ salvo, entrega pendente',
    message: `Mensagem salva. Entrega pendente. As tentativas automáticas têm uma janela de ${WINDOW_HOURS} horas.`,
  },
};

const DELIVERED_TITLE = {
  [SITE_LOCALE.en]: '✓ message delivered',
  [SITE_LOCALE.pt]: '✓ mensagem entregue',
};

describe.each(Object.values(SITE_LOCALE))('the queued notice (%s)', (locale) => {
  const copy = contactContent[locale];

  it('says the message is saved, delivery is pending and for how long the automatic retries run', () => {
    expect(copy.queued.message).toBe(QUEUED[locale].message);
  });

  it('keeps the pending title apart from the delivered title', () => {
    expect(copy.queued.title).toBe(QUEUED[locale].title);
    expect(copy.success.title).toBe(DELIVERED_TITLE[locale]);
  });
});
