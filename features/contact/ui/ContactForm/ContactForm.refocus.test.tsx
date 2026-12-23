import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { fillValidForm } from './ContactForm.setup';
import { messageStore } from './messageStore';

const LOCALE = SITE_LOCALE.en;
const SERVER_ERROR_STATUS = 500;

let mounted: MountedClient | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  messageStore.reset();
  vi.unstubAllGlobals();
});

async function open() {
  mounted = await mountClient(
    createElement(ContactForm, { copy: contactCopy[LOCALE], chrome: contactChrome[LOCALE] }),
  );
  const { container } = mounted;
  const form = within(container);
  const copy = contactCopy[LOCALE].form;
  const user = setupUser();
  return {
    container,
    user,
    name: form.getByRole('textbox', { name: copy.nameLabel }),
    summary: () => form.getByRole('alert'),
    submit: async () => {
      await user.click(form.getByRole('button', { name: copy.submit }));
      await flushMicrotasks();
    },
  };
}

describe('the failure summary takes focus on every failed submit', () => {
  it('refocuses the validation summary after focus moved to a field and the submit fails again', async () => {
    const { submit, user, name, summary } = await open();

    await submit();
    expect(summary()).not.toBeNull();
    expect(document.activeElement).toBe(summary());

    await user.click(name);
    expect(document.activeElement).toBe(name);

    await submit();
    expect(document.activeElement).toBe(summary());
  });

  it('refocuses the request-failure summary after focus moved to a field and the send fails again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ ok: false }), { status: SERVER_ERROR_STATUS }),
      ),
    );
    const { container, submit, user, name, summary } = await open();
    await fillValidForm(container);

    await submit();
    expect(summary()).not.toBeNull();
    expect(document.activeElement).toBe(summary());

    await user.click(name);
    expect(document.activeElement).toBe(name);

    await submit();
    expect(document.activeElement).toBe(summary());
  });
});
