import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const REF = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';

setup();

describe.each(Object.values(SITE_LOCALE))('contact form refused by the server (%s)', (locale) => {
  let mounted: MountedClient;
  const copy = contactCopy[locale];

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  it('says the message was not sent, keeps the text and offers the email address', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { ok: false, requestId: REF, error: { code: 'rejected', message: 'request rejected' } },
          { status: 400 },
        ),
      ),
    );
    mounted = await mountClient(createElement(ContactForm, contactFormProps(locale)));
    const form = within(mounted.container);
    const user = await fillValidForm(mounted.container);
    await user.click(form.getByRole('button', { name: copy.form.submit }));
    await flushMicrotasks();

    const alert = form.getByRole('alert');
    expect(alert.textContent).toContain(copy.errors.requestFailed);
    expect(alert.textContent).toContain(copy.form.retained);
    expect(within(alert).getByRole('link').getAttribute('href')).toContain(
      `mailto:${copy.section.email}`,
    );
    expect(
      form.getAllByRole<HTMLInputElement | HTMLTextAreaElement>('textbox').map((f) => f.value),
    ).toEqual(['Ada', 'ada@example.com', 'A platform engineering opportunity.']);
  });
});
