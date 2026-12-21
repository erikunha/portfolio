import { render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

const page = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => page.pathname }));

setup();

describe('contact form locale header and server message', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
    page.pathname = '/';
  });

  async function submitAt(pathname: string, response: Response) {
    page.pathname = pathname;
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal('fetch', fetchMock);
    mounted = await mountClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.pt],
        chrome: contactChrome[SITE_LOCALE.pt],
      }),
    );
    const user = await fillValidForm(mounted.container);
    await user.click(
      within(mounted.container).getByRole('button', {
        name: contactCopy[SITE_LOCALE.pt].form.submit,
      }),
    );
    await flushMicrotasks();
    return { fetchMock, container: mounted.container };
  }

  it.each([
    ['/pt', SITE_LOCALE.pt],
    ['/pt/links', SITE_LOCALE.pt],
    ['/', SITE_LOCALE.en],
  ])('sends the page locale for %s as %s', async (pathname, expected) => {
    const { fetchMock } = await submitAt(pathname, Response.json({ ok: true }, { status: 200 }));
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)[SITE_LOCALE_HEADER]).toBe(expected);
  });

  it('words a storage failure from its own copy, not the server message', async () => {
    const { container } = await submitAt(
      '/pt',
      Response.json(
        { ok: false, error: { code: 'storage_unavailable', message: 'storage unavailable' } },
        { status: 503 },
      ),
    );
    const text = within(container).getByRole('alert').textContent ?? '';
    expect(text).toContain(contactCopy[SITE_LOCALE.pt].errors.storageUnavailable);
    expect(text, 'the server text of a generic handler is English and internal').not.toContain(
      'storage unavailable',
    );
  });
});

describe.each(Object.values(SITE_LOCALE))('contact form submitting lock (%s)', (locale) => {
  let mounted: MountedClient;
  const copy = contactCopy[locale];

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  async function submitPending() {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    mounted = await mountClient(
      createElement(ContactForm, { copy, chrome: contactChrome[locale] }),
    );
    const { container } = mounted;
    const user = await fillValidForm(container);
    await user.click(within(container).getByRole('button', { name: copy.form.submit }));
    await flushMicrotasks();
    return container;
  }

  it('labels the busy button with the sending verb and keeps it as wide as the longest label', async () => {
    const container = await submitPending();
    const button = within(container).getByRole('button', { name: copy.form.submitting });
    const expected = locale === SITE_LOCALE.pt ? 'ENVIANDO...' : 'SENDING...';

    expect(button?.textContent).toBe(expected);
    expect(copy.form.submitting).toBe(expected);
    const reserve = button?.getAttribute('data-reserve') ?? '';
    expect(reserve.length).toBeGreaterThanOrEqual(copy.form.submit.length);
    expect(reserve.length).toBeGreaterThanOrEqual(copy.form.submitting.length);
    expect([copy.form.submit, copy.form.submitting]).toContain(reserve);
  });

  it('locks the fields read-only while the request is pending and keeps the typed text', async () => {
    const container = await submitPending();
    const fields = within(container).getAllByRole('textbox') as (
      | HTMLInputElement
      | HTMLTextAreaElement
    )[];

    expect(fields).toHaveLength(3);
    for (const field of fields) {
      expect(field.readOnly).toBe(true);
      expect(field.value).not.toBe('');
    }
  });

  it('unlocks the fields once the send fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: false }, { status: 500 })),
    );
    mounted = await mountClient(
      createElement(ContactForm, { copy, chrome: contactChrome[locale] }),
    );
    const { container } = mounted;
    const user = await fillValidForm(container);
    await user.click(within(container).getByRole('button', { name: copy.form.submit }));
    await flushMicrotasks();

    const name = within(container).getByRole<HTMLInputElement>('textbox', {
      name: copy.form.nameLabel,
    });
    expect(name?.readOnly).toBe(false);
    expect(name?.value).toBe('Ada');
  });
});

describe.each([
  [SITE_LOCALE.en, 'fields need fixing', 'you@company.com'],
  [SITE_LOCALE.pt, 'campos precisam de ajuste', 'voce@empresa.com'],
])('contact field errors (%s)', (locale, summaryTail, example) => {
  const copy = contactCopy[locale];

  function errorOf(input: HTMLElement) {
    const id = input
      .getAttribute('aria-describedby')
      ?.split(' ')
      .find((part) => part.endsWith('-error'));
    return document.getElementById(id ?? '')?.textContent;
  }

  async function submitWithEmail(email: string) {
    vi.stubGlobal('fetch', vi.fn());
    const { container } = render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    const user = await fillValidForm(container);
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: copy.form.emailLabel });
    await user.clear(input);
    if (email) await user.type(input, email);
    await user.click(screen.getByRole('button', { name: copy.form.submit }));
    return input;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the summary with a bang and the count, in the page language', async () => {
    render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: copy.form.submit }));

    const summary = screen.getByRole('alert');
    expect(summary.textContent?.startsWith('! 3 ')).toBe(true);
    expect(summary.textContent).toContain(summaryTail);
    expect(document.activeElement).toBe(summary);
  });

  it('says what is missing from an email that has an @ but no domain', async () => {
    const input = await submitWithEmail('erik@');

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.value).toBe('erik@');
    expect(errorOf(input)).toBe(
      locale === SITE_LOCALE.pt
        ? `> falta o domínio, por exemplo ${example}`
        : `> missing the domain, for example ${example}`,
    );
  });

  it('says the @ is missing when an email has none', async () => {
    const input = await submitWithEmail('erik.example.com');

    expect(errorOf(input)).toBe(
      locale === SITE_LOCALE.pt
        ? `> falta o @, por exemplo ${example}`
        : `> missing the @, for example ${example}`,
    );
  });

  it('asks for an email when the field is empty', async () => {
    const input = await submitWithEmail('');

    expect(errorOf(input)).toBe(
      locale === SITE_LOCALE.pt
        ? `> informe seu email, por exemplo ${example}`
        : `> add your email, for example ${example}`,
    );
  });

  it('falls back to a format hint for any other bad email', async () => {
    const input = await submitWithEmail('name @site.com');

    expect(errorOf(input)).toBe(
      locale === SITE_LOCALE.pt
        ? `> confira o formato, por exemplo ${example}`
        : `> check the format, for example ${example}`,
    );
  });

  it('tells a short message how many characters it has and needs, and keeps the text', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { container } = render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    const user = await fillValidForm(container);
    const message = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: copy.form.messageLabel,
    });
    await user.clear(message);
    await user.type(message, '  oi  ');
    await user.click(screen.getByRole('button', { name: copy.form.submit }));

    expect(errorOf(message)).toBe(
      locale === SITE_LOCALE.pt
        ? '> escreva ao menos 10 caracteres, você tem 2'
        : '> write at least 10 characters, you have 2',
    );
    expect(message.value).toBe('  oi  ');
  });

  it('asks for a name when it is blank and caps a long one', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { container } = render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    const user = await fillValidForm(container);
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: copy.form.nameLabel });
    await user.clear(name);
    await user.type(name, '   ');
    await user.click(screen.getByRole('button', { name: copy.form.submit }));
    expect(errorOf(name)).toBe(
      locale === SITE_LOCALE.pt ? '> informe seu nome' : '> add your name',
    );

    expect(name.maxLength).toBe(120);
    name.removeAttribute('maxlength');
    await user.click(name);
    await user.keyboard('{Control>}a{/Control}');
    await user.paste('A'.repeat(121));
    expect(name.value).toBe('A'.repeat(121));
    expect(errorOf(name)).toBe(
      locale === SITE_LOCALE.pt
        ? '> use no máximo 120 caracteres, você tem 121'
        : '> use at most 120 characters, you have 121',
    );
    name.maxLength = 120;
    await user.clear(name);
    await user.type(name, 'A'.repeat(121));
    expect(name.value).toBe('A'.repeat(120));
  });
});
