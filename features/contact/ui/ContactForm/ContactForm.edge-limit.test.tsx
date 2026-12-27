import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { ContactForm } from './ContactForm.client';
import { fillValidForm, setup } from './ContactForm.setup';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

setup();

const cases = Object.values(SITE_LOCALE).flatMap((locale) => [
  { locale, retry: 'without', headers: {} },
  { locale, retry: 'with', headers: { 'Retry-After': '60' } },
]);

describe.each(cases)(
  'contact form limited before the route ($locale, $retry Retry-After)',
  ({ locale, headers }) => {
    let mounted: MountedClient;
    const copy = contactCopy[locale];

    afterEach(() => {
      mounted?.unmount();
      vi.unstubAllGlobals();
    });

    it('says there were too many attempts, keeps the text and sends once', async () => {
      const send = vi.fn(
        async () =>
          new Response('Too Many Requests', { status: HTTP_STATUS.tooManyRequests, headers }),
      );
      vi.stubGlobal('fetch', send);
      mounted = await mountClient(createElement(ContactForm, contactFormProps(locale)));
      const form = within(mounted.container);
      const user = await fillValidForm(mounted.container);
      await user.click(form.getByRole('button', { name: copy.form.submit }));
      await flushMicrotasks();

      const alert = form.getByRole('alert');
      expect(alert.textContent).toContain(copy.errors.rateLimited);
      expect(alert.textContent).not.toContain(copy.errors.requestFailed);
      expect(alert.textContent).toContain(copy.form.retained);
      expect(
        form.getAllByRole<HTMLInputElement | HTMLTextAreaElement>('textbox').map((f) => f.value),
      ).toEqual(['Ada', 'ada@example.com', 'A platform engineering opportunity.']);
      expect(send).toHaveBeenCalledTimes(1);
    });
  },
);
