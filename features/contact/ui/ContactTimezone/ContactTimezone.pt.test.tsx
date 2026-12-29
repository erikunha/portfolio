import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { messageStore } from '../ContactForm/messageStore';
import { preloadCities } from './ContactTimezone.cities.fake';
import { ContactTimezone } from './ContactTimezone.client';

vi.mock('@/lib/timezone/zones', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/timezone/zones')>()),
  detectTimeZone: () => 'Europe/Berlin',
}));

const ENGLISH_JOINER = /\bto\b/;

beforeAll(preloadCities);

describe('ContactTimezone overlap line in pt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T15:00:00Z'));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('joins the shared window with the pt word and no English joiner', () => {
    render(<ContactTimezone copy={contactCopy[SITE_LOCALE.pt].timezone} />);
    const text = screen.getByText(/\d{2}:\d{2} às \d{2}:\d{2} seu horário/).textContent ?? '';
    expect(text).toMatch(/\d{2}:\d{2} às \d{2}:\d{2} seu horário/);
    expect(text).not.toMatch(ENGLISH_JOINER);
  });
});

describe('ContactTimezone place names in pt', () => {
  const copy = contactCopy[SITE_LOCALE.pt].timezone;
  const setup = () => {
    render(<ContactTimezone copy={copy} />);
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  };

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-01-15T15:00:00Z'));
    messageStore.set('');
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('writes the detected zone in Portuguese and names no city', () => {
    setup();

    expect(
      screen.getByText('Europe/Berlin', { selector: 'strong' }).parentElement?.textContent,
    ).toBe('Seu fuso: Europe/Berlin');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('você: UTC+1,');
  });

  it('proposes the call with the offset of a detected zone', async () => {
    const user = setup();

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(messageStore.getSnapshot()).toContain('(UTC+1)');
  });

  it('announces a picked city by its Portuguese name', async () => {
    const user = setup();

    await user.type(screen.getByRole('combobox'), 'japao');
    expect(screen.getAllByRole('option')[0]?.textContent).toContain('Tóquio Japão');
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(screen.getByText(/^Prévia: Tóquio/)).toBeInTheDocument();
    await user.keyboard('{Enter}');
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText(/Fuso definido: Tóquio \/ Japão\./)).toBeInTheDocument();
    expect(screen.getByText('Asia/Tokyo', { selector: 'strong' }).parentElement?.textContent).toBe(
      'Seu fuso: Asia/Tokyo',
    );
    expect(screen.getByText('Tóquio / Japão')).toBeInTheDocument();
  });
});
