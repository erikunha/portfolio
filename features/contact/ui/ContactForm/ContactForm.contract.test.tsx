import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_VECTORS,
  type ClientVector,
  type CopyPath,
  SYNTHETIC_VISITOR,
  UNEXPECTED_SERVER_TEXT,
} from '@/__tests__/contact/contact-contract-vectors';
import { contactCopy } from '@/content/contact-copy';
import { linksContent } from '@/content/links';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { messageStore } from './messageStore';

const DELIVERED_BODY = { ok: true, requestId: 'a-request-id' };

const responseFor = (vector: ClientVector) =>
  vector.raw === undefined
    ? Response.json(vector.body, { status: vector.status })
    : new Response(vector.raw, { status: vector.status });

const copyAt = (locale: 'en' | 'pt', path: CopyPath): string => {
  const [group, key] = path;
  return (contactCopy[locale][group] as Record<string, string>)[key] as string;
};

const bodyOf = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
  JSON.parse(String((fetchMock.mock.calls[call] as [string, RequestInit])[1].body)) as Record<
    string,
    string
  >;

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => messageStore.reset());
});

describe.each(Object.values(SITE_LOCALE))('contact form protocol results (%s)', (locale) => {
  const copy = contactCopy[locale];

  const fields = () => ({
    name: screen.getByRole('textbox', { name: copy.form.nameLabel }),
    email: screen.getByRole('textbox', { name: copy.form.emailLabel }),
    message: screen.getByRole('textbox', { name: copy.form.messageLabel }),
  });

  async function send(user: ReturnType<typeof setupUser>) {
    await user.click(screen.getByRole('button', { name: copy.form.submit }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: copy.form.submitting })).toBeNull();
      expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    });
  }

  async function submit(vector: ClientVector) {
    const user = setupUser();
    const fetchMock = vi.fn(async () => responseFor(vector));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    const { name, email, message } = fields();
    await user.type(name, SYNTHETIC_VISITOR.name);
    await user.type(email, SYNTHETIC_VISITOR.email);
    await user.type(message, SYNTHETIC_VISITOR.message);
    await send(user);
    return { fetchMock, user };
  }

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'delivered'))(
    '$name',
    (vector) => {
      it('shows the delivered notice and nothing pending', async () => {
        await submit(vector);

        expect(screen.getByRole('status').textContent).toContain(copy.success.title);
        expect(screen.queryByText(copy.queued.title)).toBeNull();
        expect(document.querySelector('form')).toBeNull();
      });
    },
  );

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'queued'))('$name', (vector) => {
    it('shows the pending notice with its own title, a status role and the LinkedIn way', async () => {
      await submit(vector);

      const queued = screen.getByRole('status');
      expect(queued.getAttribute('role')).toBe('status');
      expect(queued.textContent).toContain(copy.queued.title);
      expect(queued.textContent).toContain(copy.queued.message);
      const link = within(queued).getByRole('link');
      expect(link?.getAttribute('href')).toBe(
        linksContent.pills.find((pill) => pill.id === 'linkedin')?.href,
      );
      expect(screen.queryByText(copy.success.title)).toBeNull();
    });
  });

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'error'))('$name', (vector) => {
    it('says the send failed in its own words, keeps the text and offers email', async () => {
      await submit(vector);

      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain(copyAt(locale, vector.message as CopyPath));
      expect(alert.textContent).toContain(copy.form.retained);
      expect(alert.textContent).not.toContain(UNEXPECTED_SERVER_TEXT);
      expect(within(alert).getByRole('link')?.getAttribute('href')).toMatch(/^mailto:/);
      expect(screen.queryByText(copy.success.title)).toBeNull();
      expect(screen.queryByText(copy.queued.title)).toBeNull();
      for (const [name, field] of Object.entries(fields())) {
        expect(field).toHaveValue(SYNTHETIC_VISITOR[name as keyof typeof SYNTHETIC_VISITOR]);
        expect(field).not.toHaveAttribute('readonly');
      }
    });

    it('sends the same fields again when the visitor retries and the server accepts', async () => {
      const { fetchMock, user } = await submit(vector);
      fetchMock.mockImplementation(async () => Response.json(DELIVERED_BODY, { status: 200 }));

      await send(user);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(bodyOf(fetchMock, 1)).toEqual(bodyOf(fetchMock, 0));
      expect(bodyOf(fetchMock, 0)).toMatchObject(SYNTHETIC_VISITOR);
      expect(screen.getByRole('status').textContent).toContain(copy.success.title);
    });
  });
});
