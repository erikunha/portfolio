import '@/lib/errors/error-bridge.client';
import { within } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { flushMicrotasks, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { listRefs, removeRef, subscribeRefs } from '@/lib/state/request-refs.client';
import { ContactForm } from './ContactForm.client';
import { fillValidForm } from './ContactForm.setup';
import { messageStore } from './messageStore';

const REF = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const PAGE_QUERY = '?token=abc123';
const REQUEST_TIMEOUT_MS = 20_000;
const TYPED_SECRETS = ['Ada', 'ada@example.com', 'platform engineering', 'abc123'];
const copy = contactCopy.en;

describe('a contact send when our own code fails', () => {
  let mounted: MountedClient | undefined;
  let reportError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
  let reports: string[];

  function serve(reply: (signal: AbortSignal) => Promise<Response>) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url !== '/api/log') return reply(init.signal as AbortSignal);
        reports.push(String(init.body));
        return new Response(null, { status: 204 });
      }),
    );
  }

  const accepted = async () => Response.json({ ok: true, requestId: REF });

  async function submit() {
    mounted = await mountClient(createElement(ContactForm, contactFormProps(SITE_LOCALE.en)));
    const user = await fillValidForm(mounted.container);
    await user.click(within(mounted.container).getByRole('button', { name: copy.form.submit }));
    await flushMicrotasks();
    return mounted.container;
  }

  const fieldValue = (container: HTMLElement, name: RegExp) =>
    within(container).getByRole<HTMLInputElement>('textbox', { name }).value;

  beforeEach(() => {
    window.sessionStorage.clear();
    for (const ref of listRefs()) removeRef(ref);
    window.history.replaceState(null, '', `/${PAGE_QUERY}`);
    reports = [];
    reportError = vi.fn((error: unknown) => {
      window.dispatchEvent(new ErrorEvent('error', { error, message: String(error) }));
    });
    vi.stubGlobal('reportError', reportError);
  });
  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    act(() => messageStore.reset());
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the fields, offers the email and reports once when reading the answer throws', async () => {
    const defect = new TypeError('the answer could not be read');
    serve(async () => {
      const response = await accepted();
      Object.defineProperty(response, 'ok', {
        get() {
          throw defect;
        },
      });
      return response;
    });

    const container = await submit();

    const alert = within(container).getByRole('alert');
    expect(within(alert).getByRole<HTMLAnchorElement>('link').href).toMatch(/^mailto:/);
    expect(fieldValue(container, /name:/i)).toBe('Ada');
    expect(fieldValue(container, /email:/i)).toBe('ada@example.com');
    expect(fieldValue(container, /message:/i)).toBe('A platform engineering opportunity.');
    expect(reportError.mock.calls).toEqual([[defect]]);
    await vi.waitFor(() => expect(reports).toHaveLength(1));
    for (const secret of TYPED_SECRETS) expect(reports[0]).not.toContain(secret);
  });

  it('still shows success and reports once when saving the reference throws', async () => {
    const defect = new TypeError('a reference listener is broken');
    const unsubscribe = subscribeRefs(() => {
      throw defect;
    });
    serve(accepted);

    const container = await submit();
    unsubscribe();

    expect(within(container).queryByRole('alert')).toBeNull();
    expect(within(container).queryByRole('button', { name: copy.form.submit })).toBeNull();
    expect(reportError.mock.calls).toEqual([[defect]]);
    await vi.waitFor(() => expect(reports).toHaveLength(1));
    for (const secret of TYPED_SECRETS) expect(reports[0]).not.toContain(secret);
  });

  it('reports nothing when the request fails', async () => {
    serve(() => Promise.reject(new TypeError('Failed to fetch')));

    const container = await submit();

    expect(within(container).getByRole('alert')).toBeTruthy();
    expect(fieldValue(container, /email:/i)).toBe('ada@example.com');
    expect(reportError).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });

  it('reports nothing when the request passes its time limit', async () => {
    serve(
      (signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        }),
    );
    mounted = await mountClient(createElement(ContactForm, contactFormProps(SITE_LOCALE.en)));
    const container = mounted.container;
    await fillValidForm(container);
    vi.useFakeTimers();

    await act(async () => {
      within(container).getByRole<HTMLButtonElement>('button', { name: copy.form.submit }).click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    });

    expect(within(container).getByRole('alert')).toBeTruthy();
    expect(reportError).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });
});
