import { readFileSync } from 'node:fs';
import path from 'node:path';
import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactPrivacyNotice } from '../ContactPrivacyNotice';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

setup();

describe('ContactForm accessibility', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderForm(): Promise<HTMLElement> {
    mounted = await mountClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.en],
        chrome: contactChrome[SITE_LOCALE.en],
        privacy: createElement(ContactPrivacyNotice, {
          notice: contactCopy[SITE_LOCALE.en].form.privacy,
        }),
      }),
    );
    return mounted.container;
  }

  it('exposes name, email, and message inputs in the tab sequence', async () => {
    const container = await renderForm();
    const form = within(container);
    const name = form.getByRole('textbox', { name: /name:/i });
    const email = form.getByRole('textbox', { name: /email:/i });
    const message = form.getByRole('textbox', { name: /message:/i });
    const user = setupUser();

    for (const field of [name, email, message]) {
      expect(field.tabIndex).toBeGreaterThanOrEqual(0);
      await user.tab();
      expect(document.activeElement).toBe(field);
    }
  });

  it('removes the honeypot field from the tab sequence', async () => {
    const container = await renderForm();
    const honeypot = within(container).getByTestId('contact-honeypot');
    expect(honeypot).not.toBeNull();
    expect(honeypot?.getAttribute('tabindex')).toBe('-1');
    expect(honeypot?.getAttribute('aria-hidden')).toBe('true');
  });

  it('uses a real submit button so Enter/Space activate it without JS', async () => {
    const container = await renderForm();
    const submit = within(container).getByRole('button', {
      name: contactCopy[SITE_LOCALE.en].form.submit,
    });
    expect(submit.tagName).toBe('BUTTON');
    expect(submit.getAttribute('type')).toBe('submit');
    expect(submit.tabIndex).toBeGreaterThanOrEqual(0);
  });

  it('announces the send state through one polite status line, not through the button', async () => {
    const container = await renderForm();
    const form = within(container);
    const status = form.getByRole('status');
    const submit = form.getByRole('button', { name: contactCopy[SITE_LOCALE.en].form.submit });
    expect(status.textContent).toBe(contactCopy[SITE_LOCALE.en].form.waiting);
    expect(submit.parentElement?.hasAttribute('aria-live')).toBe(false);
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(0);
  });

  it('states how long a message is kept, where the email copy lives, and that the IP becomes a code', async () => {
    const container = await renderForm();
    const link = within(container).getByRole('link', { name: 'Privacy' });
    expect(link.getAttribute('href')).toBe('/privacy');
    expect(link.closest('p')?.textContent).toBe(
      'Your message is stored for 90 days (Upstash) and reaches my email through Resend, where it stays without a limit. Your IP becomes a code and is not saved with it. Details in Privacy.',
    );
  });

  it('keyboard form submission triggers the request and announces errors via role="alert"', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: 'internal_error', message: 'server boom' },
          }),
          { status: 500 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const container = await renderForm();

    const form = within(container);
    expect(form.queryByRole('alert')).toBeNull();

    const user = await fillValidForm(container);
    await user.tab();
    expect(document.activeElement).toBe(
      form.getByRole('button', { name: contactCopy[SITE_LOCALE.en].form.submit }),
    );
    await user.keyboard('{Enter}');
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/contact',
      expect.objectContaining({
        method: 'POST',
      }),
    );

    const alert = form.getByRole('alert');
    expect(alert.textContent).toContain('could not send right now');
  });
});

describe('contact form error region', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the error message in a role="alert" live region after a failed submit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ok: false, error: { code: 'internal_error', message: 'boom' } }),
            { status: 500 },
          ),
      ),
    );

    mounted = await mountClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.en],
        chrome: contactChrome[SITE_LOCALE.en],
      }),
    );
    const { container } = mounted;

    const form = within(container);
    expect(form.queryByRole('alert')).toBeNull();

    const user = await fillValidForm(container);
    await user.click(form.getByRole('button', { name: contactCopy[SITE_LOCALE.en].form.submit }));
    await flushMicrotasks();

    const alert = form.getByRole('alert');
    expect(alert.textContent).toContain('could not send right now');
  });
});

describe('focus rings', () => {
  it('base.css ships a button:focus-visible rule', () => {
    // behavioral-test-allow: reads the shipped stylesheet build asset; jsdom cannot evaluate :focus-visible
    const base = readFileSync(path.resolve(__dirname, '../../../../app/css/base.css'), 'utf-8');
    expect(base).toMatch(/button:focus-visible/);
  });
});
