import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function type(name: string, value: string) {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);
  fireEvent.change(field as HTMLElement, { target: { value } });
}

async function send() {
  await act(async () => {
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
  });
  await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
}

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

  async function submit(vector: ClientVector) {
    const fetchMock = vi.fn(async () => responseFor(vector));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactForm copy={copy} chrome={contactChrome[locale]} />);
    type('name', SYNTHETIC_VISITOR.name);
    type('email', SYNTHETIC_VISITOR.email);
    type('message', SYNTHETIC_VISITOR.message);
    await send();
    return fetchMock;
  }

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'delivered'))(
    '$name',
    (vector) => {
      it('shows the delivered notice and nothing pending', async () => {
        await submit(vector);

        expect(screen.getByTestId('contact-success').textContent).toContain(copy.success.title);
        expect(screen.queryByTestId('contact-queued')).toBeNull();
        expect(document.querySelector('form')).toBeNull();
      });
    },
  );

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'queued'))('$name', (vector) => {
    it('shows the pending notice with its own title, a status role and the LinkedIn way', async () => {
      await submit(vector);

      const queued = screen.getByTestId('contact-queued');
      expect(queued.getAttribute('role')).toBe('status');
      expect(queued.textContent).toContain(copy.queued.title);
      expect(queued.textContent).toContain(copy.queued.message);
      const link = queued.querySelector('a');
      expect(link?.getAttribute('href')).toBe(
        linksContent.pills.find((pill) => pill.id === 'linkedin')?.href,
      );
      expect(screen.queryByTestId('contact-success')).toBeNull();
    });
  });

  describe.each(CLIENT_VECTORS.filter((vector) => vector.view === 'error'))('$name', (vector) => {
    it('says the send failed in its own words, keeps the text and offers email', async () => {
      await submit(vector);

      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain(copyAt(locale, vector.message as CopyPath));
      expect(alert.textContent).toContain(copy.form.retained);
      expect(alert.textContent).not.toContain(UNEXPECTED_SERVER_TEXT);
      expect(alert.querySelector('a')?.getAttribute('href')).toMatch(/^mailto:/);
      expect(screen.queryByTestId('contact-success')).toBeNull();
      expect(screen.queryByTestId('contact-queued')).toBeNull();
      for (const [name, value] of Object.entries(SYNTHETIC_VISITOR)) {
        const field = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
        expect(field?.value).toBe(value);
        expect(field?.readOnly).toBe(false);
      }
    });

    it('sends the same fields again when the visitor retries and the server accepts', async () => {
      const fetchMock = await submit(vector);
      fetchMock.mockImplementation(async () => Response.json(DELIVERED_BODY, { status: 200 }));

      await send();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(bodyOf(fetchMock, 1)).toEqual(bodyOf(fetchMock, 0));
      expect(bodyOf(fetchMock, 0)).toMatchObject(SYNTHETIC_VISITOR);
      expect(screen.getByTestId('contact-success').textContent).toContain(copy.success.title);
    });
  });
});
