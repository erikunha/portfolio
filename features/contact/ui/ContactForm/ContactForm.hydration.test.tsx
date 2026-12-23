import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hydrateClient, type MountedClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { ContactForm } from './ContactForm.client';
import { messageStore } from './messageStore';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const TYPED = { name: 'Ada Lovelace', email: 'ada@example.com', message: 'Typed before scripts.' };

const copy = contactCopy[SITE_LOCALE.en];

function field(container: HTMLElement, name: string) {
  return within(container).getByRole('textbox', { name }) as HTMLInputElement | HTMLTextAreaElement;
}

describe('ContactForm hydrating over markup the visitor already typed into', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    messageStore.reset();
  });

  it('adopts the text in the server-rendered fields into its state', async () => {
    mounted = await hydrateClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.en],
        chrome: contactChrome[SITE_LOCALE.en],
      }),
      (container) => {
        field(container, copy.form.nameLabel).value = TYPED.name;
        field(container, copy.form.emailLabel).value = TYPED.email;
        field(container, copy.form.messageLabel).value = TYPED.message;
      },
    );

    expect(field(mounted.container, copy.form.nameLabel).value, 'name kept').toBe(TYPED.name);
    expect(field(mounted.container, copy.form.emailLabel).value, 'email kept').toBe(TYPED.email);
    expect(
      messageStore.getSnapshot(),
      'the message typed before hydration is the controlled state, so a submit sends it',
    ).toBe(TYPED.message);
    expect(field(mounted.container, copy.form.messageLabel)).toHaveAccessibleDescription(
      expect.stringContaining(`${TYPED.message.length}`),
    );
  });

  it('leaves empty fields empty', async () => {
    mounted = await hydrateClient(
      createElement(ContactForm, {
        copy: contactCopy[SITE_LOCALE.en],
        chrome: contactChrome[SITE_LOCALE.en],
      }),
      () => undefined,
    );

    expect(messageStore.getSnapshot()).toBe('');
    expect(field(mounted.container, copy.form.nameLabel).value).toBe('');
  });
});
