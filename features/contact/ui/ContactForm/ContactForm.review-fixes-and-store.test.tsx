import { render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';
import { messageStore } from './messageStore';

setup();

describe('contact client dependency boundary', () => {
  it('loads the client island without evaluating Zod', async () => {
    vi.resetModules();
    vi.doMock('zod', () => {
      throw new Error('ContactForm must load without Zod in its runtime dependencies');
    });
    try {
      const client = await import('./ContactForm.client');
      expect(typeof client.ContactForm).toBe('function');
    } finally {
      vi.doUnmock('zod');
      vi.resetModules();
    }
  });
});

describe('contact cross-review fixes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts the trimmed message length the validator and the API use', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.type(screen.getByRole('textbox', { name: '$ message:' }), '   aaaa   ');
    expect(screen.getByText('4/2000')).toBeVisible();
  });

  it.each([
    'ada@example.com',
    'a..b@example.com',
    '.ada@example.com',
    'ada.@example.com',
    'ada@-example.com',
    'ada@example.c',
    'ada@@example.com',
    "o'brien+tag@sub.example.org",
    'ada@example',
  ])('client email check agrees with the server schema for %s', async (email) => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.type(screen.getByRole('textbox', { name: /name:/i }), 'Ada');
    await user.type(screen.getByRole('textbox', { name: /email:/i }), email);
    await user.type(
      screen.getByRole('textbox', { name: /message:/i }),
      'A platform engineering opportunity.',
    );
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    await flushMicrotasks();
    const serverAccepts = z.string().trim().email().safeParse(email).success;
    expect(fetchMock.mock.calls.length === 1).toBe(serverAccepts);
  });

  it('names the focused error summary through its heading', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    const summary = screen.getByRole('alert');
    const labelId = summary.getAttribute('aria-labelledby') as string;
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId)?.textContent).toBe('! 3 fields need fixing:');
    expect(screen.getByRole('alert', { name: '! 3 fields need fixing:' })).toBe(summary);
  });

  it('summarises the invalid fields on one line with a link per field', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    const summary = screen.getByRole('alert');
    expect(
      within(summary).getAllByRole('paragraph').length,
      'the summary reads as one line, not a list of rows',
    ).toBe(1);
    expect(within(summary).queryByRole('list')).toBeNull();
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['name', 'email', 'message']);
    expect(summary.textContent).toContain('! 3 fields need fixing:');
  });

  it('names the summary when only a request error shows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: false, error: { message: 'boom' } }, { status: 500 })),
    );
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = await fillValidForm(container);
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    await flushMicrotasks();
    const summary = screen.getByRole('alert');
    expect(
      document.getElementById(summary.getAttribute('aria-labelledby') as string),
    ).not.toBeNull();
  });

  it('sends one request when the busy submit button is clicked repeatedly', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(vi.fn()));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = await fillValidForm(container);
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    const busyButton = screen.getByRole('button', { name: 'SENDING...' });
    await user.click(busyButton);
    await user.click(busyButton);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('contact form message store', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows a line appended from outside the form in the message field', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const message = screen.getByRole('textbox', { name: '$ message:' }) as HTMLTextAreaElement;
    await setupUser().type(message, 'Hello Erik');

    act(() => {
      messageStore.append('Proposed call: 13:30');
    });

    expect(message).toHaveValue('Hello Erik\nProposed call: 13:30');
    expect(screen.getByText(/^\d+\/2000$/).textContent).toBe(`${message.value.trim().length}/2000`);
  });

  it('keeps a line appended before the form mounted', () => {
    messageStore.append('Proposed call: 13:30');

    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );

    expect(screen.getByRole('textbox', { name: '$ message:' })).toHaveValue('Proposed call: 13:30');
  });

  it('writes typing back to the store so an append never drops typed text', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    await setupUser().type(screen.getByRole('textbox', { name: '$ message:' }), 'typed text');

    expect(messageStore.getSnapshot()).toBe('typed text');
  });

  it('sends the appended line with the submitted message', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = await fillValidForm(container);
    act(() => {
      messageStore.append('Proposed call: 13:30');
    });

    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    await flushMicrotasks();

    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    ) as { message: string };
    expect(body.message).toBe('A platform engineering opportunity.\nProposed call: 13:30');
  });

  it('clears the message error when an appended line makes the message valid', async () => {
    render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    const message = screen.getByRole('textbox', { name: '$ message:' });
    expect(message.getAttribute('aria-invalid')).toBe('true');

    act(() => {
      messageStore.append('Proposed call: 13:30 your time (UTC), 10:30 Erik time');
    });

    expect(message.getAttribute('aria-invalid')).toBeNull();
  });

  it('tells the store which field holds the message while the field is on screen', () => {
    const { unmount } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    const message = screen.getByRole('textbox', { name: '$ message:' });

    expect(messageStore.getFieldId()).toBe(message.id);

    unmount();
    expect(messageStore.getFieldId()).toBeNull();
  });

  it('lets go of the field once the form is replaced by the delivered panel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true })),
    );
    const { container } = render(
      <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
    );
    expect(messageStore.getFieldId()).not.toBeNull();
    const user = await fillValidForm(container);

    await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
    await flushMicrotasks();

    expect(screen.getByText('✓ message delivered')).toBeVisible();
    expect(messageStore.getFieldId(), 'no field left to focus once the form is gone').toBeNull();
  });

  it.each([
    ['delivered', Response.json({ ok: true })],
    ['queued', Response.json({ error: { code: 'queued' } }, { status: 202 })],
  ])(
    'clears the shared message after a %s send so a fresh form starts empty',
    async (_state, reply) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => reply),
      );
      const first = render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      const user = await fillValidForm(first.container);
      expect(messageStore.getSnapshot()).not.toBe('');

      await user.click(screen.getByRole('button', { name: 'EXECUTE_SEND' }));
      await flushMicrotasks();

      expect(messageStore.getSnapshot(), 'the sent text must not outlive the send').toBe('');
      first.unmount();
      render(
        <ContactForm copy={contactCopy[SITE_LOCALE.en]} chrome={contactChrome[SITE_LOCALE.en]} />,
      );
      expect(screen.getByRole('textbox', { name: '$ message:' })).toHaveValue('');
    },
  );
});
