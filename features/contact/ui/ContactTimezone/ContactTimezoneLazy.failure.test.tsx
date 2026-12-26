import { act, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { erikAvailability } from '@/lib/timezone/overlap';
import { ContactTimezoneLazy } from './ContactTimezoneLazy.client';

const chunk = vi.hoisted(() => ({ broken: true }));

vi.mock('./ContactTimezone.client', () => ({
  ContactTimezone: () => {
    if (chunk.broken) throw new Error('chunk failed to load');
    return <p>live clock</p>;
  },
}));

const copy = contactCopy[SITE_LOCALE.en].timezone;
const SAO_PAULO_OFFSET = '-03:00';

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

beforeEach(() => {
  chunk.broken = true;
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ContactTimezoneLazy when the island chunk fails', () => {
  it('says that the live clock did not load and offers to try again', async () => {
    render(panel());

    const notice = await screen.findByRole('status');

    expect(notice.textContent).toBe(copy.failed);
    expect(screen.getByRole('button', { name: copy.retry })).toBeTruthy();
    expect(screen.getByText(copy.erikHours)).toBeTruthy();
    expect(screen.getByText('static map')).toBeTruthy();
  });

  it('loads the live panel on retry and keeps what the visitor typed elsewhere', async () => {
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
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(copy.erikHours)).toBeNull();
    expect(message.value).toBe('half a sentence');
    expect(document.activeElement?.contains(screen.getByText('live clock'))).toBe(true);
  });

  it('offers the retry again when the second load fails too', async () => {
    render(panel());
    const retry = await screen.findByRole('button', { name: copy.retry });

    await act(async () => retry.click());

    expect((await screen.findByRole('status')).textContent).toBe(copy.failed);
    expect(screen.getByRole('button', { name: copy.retry })).not.toBe(retry);
  });
});

describe('ContactTimezoneLazy before the island chunk', () => {
  it('serves the hours and the static panel without script, and no control', () => {
    const served = renderToString(panel());

    expect(served).toContain(copy.erikHours);
    expect(served).toContain('static map');
    expect(served).not.toContain('<button');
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
