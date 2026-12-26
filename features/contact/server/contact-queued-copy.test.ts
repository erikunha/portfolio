import { describe, expect, it } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';

const QUEUED = {
  [SITE_LOCALE.en]: {
    title: '~ saved, send not confirmed',
    message: 'Message saved. The site will try to send it again.',
  },
  [SITE_LOCALE.pt]: {
    title: '~ salvo, envio não confirmado',
    message: 'Mensagem salva. O site vai tentar enviar de novo.',
  },
};

const DELIVERED_TITLE = {
  [SITE_LOCALE.en]: '✓ message sent',
  [SITE_LOCALE.pt]: '✓ mensagem enviada',
};

describe.each(Object.values(SITE_LOCALE))('the queued notice (%s)', (locale) => {
  const copy = contactContent[locale];

  it('says the message is saved and will be tried again, with no time limit', () => {
    expect(copy.queued.message).toBe(QUEUED[locale].message);
  });

  it('keeps the pending title apart from the delivered title', () => {
    expect(copy.queued.title).toBe(QUEUED[locale].title);
    expect(copy.success.title).toBe(DELIVERED_TITLE[locale]);
  });
});
