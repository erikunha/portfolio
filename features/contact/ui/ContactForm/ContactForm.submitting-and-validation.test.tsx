import { render, screen, waitFor, within } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

setup();

const englishCopy = contactCopy[SITE_LOCALE.en];
const submitButton = () => screen.getByRole('button', { name: englishCopy.form.submit });
const delivered = () => screen.findByText(englishCopy.success.title);

describe('contact form: submitting state', () => {
  let mounted: MountedClient;
  let resolveFetch: () => void;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps the busy submit focusable and guards duplicate requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = () => resolve(Response.json({ ok: true }));
          }),
      ),
    );

    mounted = await mountClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.en],
        chrome: contactChrome[SITE_LOCALE.en],
      }),
    );
    const { container } = mounted;

    const form = container.querySelector<HTMLFormElement>('form');
    expect(form?.getAttribute('aria-busy')).toBe('false');

    const user = await fillValidForm(container);
    await user.click(submitButton());

    expect(form?.getAttribute('aria-busy')).toBe('true');
    const submitBtn = screen.getByRole('button', { name: englishCopy.form.submitting });
    expect(submitBtn).toBeEnabled();
    expect(submitBtn).toHaveAttribute('aria-disabled', 'true');
    expect(submitBtn).toHaveFocus();
    await user.click(submitBtn);
    await user.keyboard('{Enter}');
    expect(fetch).toHaveBeenCalledOnce();

    await act(async () => {
      resolveFetch();
    });
    await flushMicrotasks();

    expect(await delivered()).toBeVisible();
    expect(container.querySelector('form')).toBeNull();
  });
});

describe.each(Object.values(SITE_LOCALE))('contact form status line (%s)', (locale) => {
  let mounted: MountedClient;
  let resolveFetch: (response: Response) => void;
  const copy = contactCopy[locale].form;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderForm() {
    mounted = await mountClient(
      createElement(ContactForm, { copy: contactCopy[locale], chrome: contactChrome[locale] }),
    );
    return mounted.container;
  }

  const statusOf = (container: HTMLElement) => within(container).getByRole('status').textContent;

  it('says it is sending while the request is pending, then reports the failed send', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );
    const container = await renderForm();
    const user = await fillValidForm(container);
    await user.click(screen.getByRole('button', { name: copy.submit }));

    expect(statusOf(container)).toBe(copy.sending);

    await act(async () => {
      resolveFetch(
        Response.json({ ok: false, error: { code: 'storage_unavailable' } }, { status: 500 }),
      );
    });
    await flushMicrotasks();

    expect(statusOf(container)).toBe(copy.statusFailed);
    expect(statusOf(container)).not.toBe(copy.waiting);
  });

  it('points at the marked fields after a rejected submit and resets once the text changes', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const container = await renderForm();
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: copy.submit }));

    expect(statusOf(container)).toBe(copy.statusInvalid);

    await user.type(screen.getByRole('textbox', { name: copy.nameLabel }), 'Ada');

    expect(statusOf(container)).toBe(copy.waiting);
  });
});

describe('contact validation and retention', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('focuses a linked summary, wires inline errors, and corrects them as inputs change', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.click(submitButton());
    const summary = screen.getByRole('alert');
    expect(document.activeElement).toBe(summary);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(within(summary).getAllByRole('link')).toHaveLength(3);
    for (const link of within(summary).getAllByRole('link')) {
      const id = link.getAttribute('href')?.slice(1) as string;
      const input = document.getElementById(id) as HTMLInputElement;
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const descriptions = input.getAttribute('aria-describedby')?.split(' ') ?? [];
      expect(
        descriptions.some((description) =>
          document.getElementById(description)?.textContent?.startsWith('> '),
        ),
      ).toBe(true);
      await user.click(link);
      expect(document.activeElement).toBe(input);
    }
    const filledUser = await fillValidForm(container);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.querySelector('[aria-invalid="true"]')).toBeNull();
    const email = screen.getByRole('textbox', { name: '$ email:' });
    await filledUser.clear(email);
    await filledUser.type(email, 'bad');
    await filledUser.click(submitButton());
    expect(document.activeElement).toBe(screen.getByRole('alert'));
    expect(within(screen.getByRole('alert')).getAllByRole('link')).toHaveLength(1);
  });

  it('counts message characters and keeps the counter described alongside a validation error', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const message = screen.getByRole('textbox', { name: '$ message:' }) as HTMLTextAreaElement;
    const user = setupUser();
    await user.type(message, 'short');
    await user.click(submitButton());
    const descriptions = message.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(descriptions.map((id) => document.getElementById(id)?.textContent)).toContain('5/2000');
    expect(descriptions).toHaveLength(2);
    await user.clear(message);
    await user.type(message, 'An adequate message.');
    const remaining = message.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(remaining).toHaveLength(1);
    expect(document.getElementById(remaining[0] ?? '')?.textContent).toBe('20/2000');
    expect(message.maxLength).toBe(2000);
  });

  it.each(['A', 'A'.repeat(120)])(
    'accepts the API name boundary and removes the delivered form',
    async (name) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ ok: true })),
      );
      const { container } = render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      const user = await fillValidForm(container);
      const nameInput = screen.getByRole('textbox', { name: '$ name:' }) as HTMLInputElement;
      await user.clear(nameInput);
      await user.paste(name);
      expect(nameInput.minLength).toBe(1);
      expect(nameInput.maxLength).toBe(120);
      await user.click(submitButton());
      await delivered();
      expect(JSON.parse(vi.mocked(fetch).mock.calls[0]?.[1]?.body as string)).toMatchObject({
        name,
        email: 'ada@example.com',
        message: 'A platform engineering opportunity.',
      });
      expect(container.querySelector('form')).toBeNull();
      expect(screen.queryByRole('button', { name: 'EXECUTE_SEND' })).toBeNull();
    },
  );

  it('rejects whitespace-only names and values beyond API limits without sending', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = await fillValidForm(container);
    const name = screen.getByRole('textbox', { name: '$ name:' }) as HTMLInputElement;
    for (const value of ['   ', 'A'.repeat(121)]) {
      await user.clear(name);
      if (value.length > name.maxLength) name.removeAttribute('maxlength');
      await user.paste(value);
      expect(name).toHaveValue(value);
      await user.click(submitButton());
      expect(name.getAttribute('aria-invalid')).toBe('true');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['x'.repeat(10), 'x'.repeat(2000)])(
    'accepts the API message boundary (%#)',
    async (message) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ ok: true })),
      );
      const { container } = render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      const user = await fillValidForm(container);
      const input = screen.getByRole('textbox', { name: '$ message:' }) as HTMLTextAreaElement;
      await user.clear(input);
      await user.paste(message);
      expect(input).toHaveValue(message);
      await user.click(submitButton());
      await delivered();
      expect(fetch).toHaveBeenCalledOnce();
      expect(container.querySelector('form')).toBeNull();
    },
  );

  it.each([' '.repeat(10), 'x'.repeat(9), 'x'.repeat(2001), '  short  '])(
    'rejects messages outside the trimmed API limits (%#)',
    async (message) => {
      vi.stubGlobal('fetch', vi.fn());
      const { container } = render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      const user = await fillValidForm(container);
      const input = screen.getByRole('textbox', { name: '$ message:' }) as HTMLTextAreaElement;
      await user.clear(input);
      if (message.length > input.maxLength) input.removeAttribute('maxlength');
      await user.paste(message);
      expect(input).toHaveValue(message);
      await user.click(submitButton());
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(screen.getByRole('alert'));
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['missing-at.example.com', 'name@', 'name@site', 'name @site.com'])(
    'rejects invalid email before sending (%s)',
    async (email) => {
      vi.stubGlobal('fetch', vi.fn());
      const { container } = render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      const user = await fillValidForm(container);
      const input = screen.getByRole('textbox', { name: '$ email:' }) as HTMLInputElement;
      await user.clear(input);
      await user.type(input, email);
      expect(input).toHaveValue(email);
      await user.click(submitButton());
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('focuses a server error, preserves values, and permits a retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json(
            {
              ok: false,
              error: { code: 'internal_error', message: 'storage unavailable, try again' },
            },
            { status: 502 },
          ),
        )
        .mockResolvedValueOnce(Response.json({ ok: true })),
    );
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = await fillValidForm(container);
    await user.click(submitButton());
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(alert.textContent).toContain('could not send right now');
    expect(alert.textContent).not.toContain('[object Object]');
    expect(within(alert).getByRole('link').getAttribute('href')).toBe(
      'mailto:erikhenriquealvescunha@gmail.com',
    );
    expect((screen.getByRole('textbox', { name: '$ name:' }) as HTMLInputElement).value).toBe(
      'Ada',
    );
    expect((screen.getByRole('textbox', { name: '$ email:' }) as HTMLInputElement).value).toBe(
      'ada@example.com',
    );
    expect((screen.getByRole('textbox', { name: '$ message:' }) as HTMLTextAreaElement).value).toBe(
      'A platform engineering opportunity.',
    );
    await user.click(submitButton());
    await delivered();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives separate forms unique field and description targets', () => {
    const { container } = render(
      <>
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />
      </>,
    );
    const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
