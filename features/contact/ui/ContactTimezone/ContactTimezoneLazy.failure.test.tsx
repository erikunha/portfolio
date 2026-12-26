import { act, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { erikAvailability } from '@/lib/timezone/overlap';
import { ContactTimezoneLazy } from './ContactTimezoneLazy.client';

const chunk = vi.hoisted(() => ({ broken: true }));

vi.mock('./ContactTimezone.client', () => ({
  get ContactTimezone() {
    if (chunk.broken) {
      throw new Error('Failed to load chunk /_next/static/chunks/clock.js from module 1');
    }
    return () => <p>live clock</p>;
  },
}));

const copy = contactCopy[SITE_LOCALE.en].timezone;
const SAO_PAULO_OFFSET = '-03:00';
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;

function saoPaulo(clock: string): Date {
  return new Date(`2026-11-02T${clock}:00${SAO_PAULO_OFFSET}`);
}

function panel() {
  return (
    <ContactTimezoneLazy copy={copy}>
      <div>static map</div>
    </ContactTimezoneLazy>
  );
}

const reload = vi.fn();
let chunkStatus = HTTP_OK;
let answered: Promise<void> = Promise.resolve();

beforeEach(() => {
  chunk.broken = true;
  chunkStatus = HTTP_OK;
  answered = Promise.resolve();
  window.sessionStorage.clear();
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('location', { ...window.location, reload });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: unknown, init?: RequestInit) => {
      if (init?.method !== 'HEAD') return new Response(null, { status: HTTP_OK });
      await answered;
      return new Response(null, { status: chunkStatus });
    }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  reload.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ContactTimezoneLazy when the island chunk fails', () => {
  it('announces that the live clock did not load and offers to try again', async () => {
    render(panel());

    const notice = await screen.findByRole('alert');

    expect(notice.textContent).toBe(copy.failed);
    expect(screen.getByRole('button', { name: copy.retry })).toBeTruthy();
    expect(screen.getByText(copy.erikHours)).toBeTruthy();
    expect(screen.getByText('static map')).toBeTruthy();
  });

  it('loads the live panel on retry, announces it and keeps what was typed elsewhere', async () => {
    render(
      <>
        <input aria-label="message" />
        {panel()}
      </>,
    );
    const message = screen.getByRole<HTMLInputElement>('textbox', { name: 'message' });
    message.value = 'half a sentence';
    const retry = await screen.findByRole('button', { name: copy.retry });
    chunk.broken = false;

    await act(async () => retry.click());

    await waitFor(() => expect(screen.getByText('live clock')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(copy.erikHours)).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(copy.loaded);
    expect(message.value).toBe('half a sentence');
    expect(document.activeElement).toBe(screen.getByRole('group', { name: copy.search.listLabel }));
    expect(document.activeElement?.contains(screen.getByText('live clock'))).toBe(true);
  });

  it('announces the failure again when the second load fails too', async () => {
    render(panel());
    const first = await screen.findByRole('alert');

    await act(async () => screen.getByRole('button', { name: copy.retry }).click());

    const second = await screen.findByRole('alert');
    expect(second.textContent).toBe(copy.failed);
    expect(second).not.toBe(first);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('offers a new page load, and does not take it itself, when the file is gone', async () => {
    chunkStatus = HTTP_NOT_FOUND;
    render(
      <>
        <input aria-label="message" defaultValue="" />
        {panel()}
      </>,
    );
    screen.getByRole<HTMLInputElement>('textbox', { name: 'message' }).value = 'half';

    await screen.findByRole('button', { name: copy.reload });

    expect(screen.getByRole('alert').textContent).toBe(copy.stale);
    expect(screen.queryByRole('button', { name: copy.retry })).toBeNull();
    expect(screen.getByText(copy.erikHours)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps one button under the focus when the answer turns it into a new page load', async () => {
    const answer = Promise.withResolvers<void>();
    answered = answer.promise;
    chunkStatus = HTTP_NOT_FOUND;
    render(
      <>
        <input aria-label="message" />
        {panel()}
      </>,
    );
    screen.getByRole<HTMLInputElement>('textbox', { name: 'message' }).value = 'half';
    const button = await screen.findByRole('button', { name: copy.retry });
    button.focus();

    await act(async () => answer.resolve());

    expect(await screen.findByRole('button', { name: copy.reload })).toBe(button);
    expect(document.activeElement).toBe(button);
    await act(async () => button.click());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads after a press of the retry button, even with empty fields', async () => {
    render(panel());
    const retry = await screen.findByRole('button', { name: copy.retry });
    chunkStatus = HTTP_NOT_FOUND;

    await act(async () => retry.click());

    expect(await screen.findByRole('button', { name: copy.reload })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads for a first answer that arrives after a press of the button', async () => {
    const answer = Promise.withResolvers<void>();
    answered = answer.promise;
    chunkStatus = HTTP_NOT_FOUND;
    render(panel());
    const retry = await screen.findByRole('button', { name: copy.retry });
    chunk.broken = false;

    await act(async () => retry.click());
    await act(async () => answer.resolve());

    expect(await screen.findByText('live clock')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('ContactTimezoneLazy before the island chunk', () => {
  it('serves the hours and the static panel without script, and no control', () => {
    const served = renderToString(panel());

    expect(served).toContain(copy.erikHours);
    expect(served).toContain('static map');
    expect(served).not.toContain('<button');
    expect(served).not.toContain('<a ');
    expect(served).not.toContain(copy.failed);
  });

  it.each(Object.values(SITE_LOCALE))(
    'names the working hours that the clock uses in %s',
    (locale) => {
      const [start, end] = contactCopy[locale].timezone.erikHours.match(/\d{2}:\d{2}/g) ?? [];

      expect(erikAvailability(saoPaulo(start ?? '')).online).toBe(true);
      expect(erikAvailability(saoPaulo(end ?? '')).online).toBe(false);
    },
  );
});
