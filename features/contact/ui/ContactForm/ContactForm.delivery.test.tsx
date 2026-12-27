import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { linksContent } from '@/content/links';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

setup();

function fasterRoute(locale: SiteLocale): string {
  const { fasterLabel, linkLabel, linkGlyph } = contactCopy[locale].queued;
  return `${fasterLabel} ${linkLabel} ${linkGlyph}`;
}

function undelivered(locale: SiteLocale): string {
  const { form, errors } = contactCopy[locale];
  return `${form.errorPrefix} ${errors.retryUnavailable}. ${form.retained}`;
}

function keptFailure(locale: SiteLocale): string {
  const { form, errors } = contactCopy[locale];
  return `${form.errorPrefix} ${errors.requestFailed}. ${form.retained}`;
}

describe('contact form delivery states', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  async function submitResponse(
    body: unknown,
    status: number,
    locale: SiteLocale = SITE_LOCALE.en,
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(body, { status })),
    );
    mounted = await mountClient(createElement(ContactForm, contactFormProps(locale)));
    const container = mounted.container;
    const user = await fillValidForm(container);
    await user.click(
      within(container).getByRole('button', { name: contactCopy[locale].form.submit }),
    );
    await flushMicrotasks();
    return mounted.container;
  }

  it.each([
    [SITE_LOCALE.en, contactCopy[SITE_LOCALE.en].form.messagePlaceholder],
    [SITE_LOCALE.pt, contactCopy[SITE_LOCALE.pt].form.messagePlaceholder],
  ])('asks for the message in plain words (%s)', async (locale, placeholder) => {
    mounted = await mountClient(createElement(ContactForm, contactFormProps(locale)));
    expect(within(mounted.container).getByPlaceholderText(placeholder)).not.toBeNull();
  });

  it.each([
    [SITE_LOCALE.en, contactCopy[SITE_LOCALE.en].form.retryEmail],
    [SITE_LOCALE.pt, contactCopy[SITE_LOCALE.pt].form.retryEmail],
  ])('says to retry or email after a failed send (%s)', async (locale, sentence) => {
    const container = await submitResponse(
      { ok: false, requestId: 'request-id', error: { code: 'internal_error', message: 'x' } },
      502,
      locale,
    );
    expect(within(container).getByRole('alert').textContent).toContain(sentence);
  });

  it('keeps the delivered success copy and test id', async () => {
    const container = await submitResponse({ ok: true, requestId: 'request-id' }, 200);
    const success = within(container).getByRole('status');
    expect(success.getAttribute('data-testid')).toBe('contact-success');
    expect(success.textContent).toContain(contactCopy[SITE_LOCALE.en].success.title);
    expect(success.textContent).toContain(contactCopy[SITE_LOCALE.en].success.message);
  });

  it('shows a receipt with only the time, without the ref, a copy control or an erase control', async () => {
    const ref = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
    const container = await submitResponse({ ok: true, requestId: ref }, 200);
    const receipt = within(container).queryByTestId('contact-receipt') as HTMLElement;
    expect(receipt.textContent).not.toContain(ref);
    expect(receipt.querySelector('.ref-chip')).toBeNull();
    expect(receipt.querySelector('time')?.textContent).toMatch(/\d{4}.*\d{2}:\d{2}/);
    expect(within(receipt).queryAllByRole('button')).toHaveLength(0);
    expect(receipt.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('shows the receipt in Portuguese on pt', async () => {
    const container = await submitResponse({ ok: true, requestId: 'abc-123' }, 200, SITE_LOCALE.pt);
    const receipt = within(container).queryByTestId('contact-receipt');
    expect(receipt?.textContent).not.toContain('abc-123');
    expect(within(receipt as HTMLElement).queryAllByRole('button')).toHaveLength(0);
    const success = within(container).getByRole('status');
    expect(success.textContent).toContain(contactCopy[SITE_LOCALE.pt].success.message);
    expect(success.textContent).toContain(contactCopy[SITE_LOCALE.pt].success.title);
  });

  it('omits the receipt when the response carries no request id', async () => {
    const container = await submitResponse({ ok: true }, 200);
    const success = within(container).getByRole('status');
    expect(within(success).getByText(contactCopy[SITE_LOCALE.en].success.title)).not.toBeNull();
    expect(within(container).queryByTestId('contact-receipt')).toBeNull();
  });

  it.each([
    [{ ok: true, requestId: 'request-id' }, 200, contactCopy[SITE_LOCALE.en].success.title],
    [
      { ok: false, requestId: 'request-id', error: { code: 'queued', message: 'Saved for retry' } },
      202,
      contactCopy[SITE_LOCALE.en].queued.title,
    ],
  ])(
    'replaces the form with a focused result while the notice is up (%#)',
    async (body, status, title) => {
      const container = await submitResponse(body, status);
      const result = within(container).getByRole('status');
      expect(within(result).getByText(title)).not.toBeNull();
      expect(document.activeElement).toBe(result);
      expect(container.querySelector('form')).toBeNull();
      expect(container.querySelector('button[type="submit"]')).toBeNull();
      expect(fetch).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [{ ok: true, requestId: 'request-id' }, 200, contactCopy[SITE_LOCALE.en].success.title],
    [
      { ok: false, requestId: 'request-id', error: { code: 'queued', message: 'Saved for retry' } },
      202,
      contactCopy[SITE_LOCALE.en].queued.title,
    ],
  ])(
    'brings the form back, focused on the message, when the notice is dismissed (%#)',
    async (body, status, title) => {
      const container = await submitResponse(body, status);
      const notice = within(container).getByRole('status');
      expect(within(notice).getByText(title)).not.toBeNull();
      const dismiss = within(notice).getByRole('button', {
        name: contactCopy[SITE_LOCALE.en].dismiss.aria,
      });

      await setupUser().click(dismiss);
      await flushMicrotasks();

      expect(within(container).queryByText(title)).toBeNull();
      const form = container.querySelector('form');
      expect(form).not.toBeNull();
      const message = within(container).getByRole('textbox', { name: /message:/i });
      expect(message).not.toBeNull();
      expect(document.activeElement).toBe(message);
      expect(
        (within(container).getByRole('textbox', { name: /name:/i }) as HTMLInputElement).value,
      ).toBe('Ada');
      expect((message as HTMLTextAreaElement).value).toBe('');
    },
  );

  it.each([
    [
      SITE_LOCALE.en,
      contactCopy[SITE_LOCALE.en].queued.title,
      contactCopy[SITE_LOCALE.en].queued.message,
      fasterRoute(SITE_LOCALE.en),
    ],
    [
      SITE_LOCALE.pt,
      contactCopy[SITE_LOCALE.pt].queued.title,
      contactCopy[SITE_LOCALE.pt].queued.message,
      fasterRoute(SITE_LOCALE.pt),
    ],
  ])(
    'announces queued without success, with the retry window and LinkedIn (%s)',
    async (locale, title, message, faster) => {
      const ref = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
      const container = await submitResponse(
        { ok: false, requestId: ref, error: { code: 'queued', message: 'Saved for retry' } },
        202,
        locale,
      );
      expect(within(container).queryByText(contactCopy[locale].success.title)).toBeNull();
      const queued = within(container).getByRole('status');
      expect(within(queued).queryByRole('alert')).toBeNull();
      expect(queued.textContent).toContain(title);
      expect(queued.textContent).toContain(message);
      expect(queued.textContent).toContain(faster);
      expect(queued.textContent).not.toContain('✓');
      const link = within(queued).getByRole('link');
      expect(link.getAttribute('href')).toBe(
        linksContent.pills.find((pill) => pill.id === 'linkedin')?.href,
      );
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(queued.textContent).not.toContain(ref);
      expect(within(queued).queryByTestId('contact-queued-ref')).toBeNull();
      expect(container.querySelector('form')).toBeNull();
    },
  );

  it('shows no request id when the queued response carries none', async () => {
    const container = await submitResponse(
      { ok: false, error: { code: 'queued', message: 'Saved for retry' } },
      202,
    );
    const queued = within(container).getByRole('status');
    expect(within(queued).getByText(contactCopy[SITE_LOCALE.en].queued.title)).not.toBeNull();
    expect(within(container).queryByTestId('contact-queued-ref')).toBeNull();
  });

  it.each([
    [SITE_LOCALE.en, 400, 'validation_failed', keptFailure(SITE_LOCALE.en)],
    [SITE_LOCALE.en, 429, 'rate_limited', 'error: too many attempts, try again later. Your'],
    [
      SITE_LOCALE.en,
      502,
      'storage_unavailable',
      'error: could not confirm that your message was saved or sent. Your text',
    ],
    [
      SITE_LOCALE.pt,
      502,
      'storage_unavailable',
      'erro: não deu para confirmar se sua mensagem foi salva ou enviada. Seu',
    ],
    [
      SITE_LOCALE.en,
      503,
      'storage_unavailable',
      'error: could not confirm that your message was saved or sent. Your text',
    ],
    [SITE_LOCALE.en, 502, 'delivery_unavailable', undelivered(SITE_LOCALE.en)],
    [SITE_LOCALE.pt, 502, 'delivery_unavailable', undelivered(SITE_LOCALE.pt)],
    [SITE_LOCALE.en, 403, 'forbidden_origin', 'error: this form only works on the site itself.'],
    [SITE_LOCALE.pt, 403, 'forbidden_origin', 'erro: este formulário só funciona no próprio site.'],
    [SITE_LOCALE.en, 502, 'internal_error', keptFailure(SITE_LOCALE.en)],
    [SITE_LOCALE.pt, 502, 'internal_error', keptFailure(SITE_LOCALE.pt)],
    [SITE_LOCALE.pt, 429, 'rate_limited', 'erro: muitas tentativas, tente de novo mais tarde. Seu'],
  ])(
    'shows localized copy for the error code, never the server message (%s %s)',
    async (locale, status, code, expected) => {
      const container = await submitResponse(
        {
          ok: false,
          requestId: 'request-id',
          error: { code, message: 'storage unavailable, try again' },
        },
        status,
        locale,
      );
      const alert = within(container).getByRole('alert');
      expect(alert?.textContent).toContain(expected);
      expect(alert?.textContent).not.toContain('storage unavailable');
      expect(alert?.textContent).not.toContain('[object Object]');
      expect(container.querySelector('form')).not.toBeNull();
    },
  );
});
