import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { contactHoursPhrase, fillCopy } from '@/content/contact-phrases';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import {
  ContactTimezone,
  copy,
  HOURS_PER_ROW,
  input,
  MINUTE,
  OFF_HOURS_INSTANT,
  ONLINE_INSTANT,
  renderAt,
  SECOND,
  setVisibility,
  testId,
} from './ContactTimezone.setup';

describe('ContactTimezone status and clocks', () => {
  it('reads ONLINE NOW while it is working hours in Sao Paulo', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-status').textContent).toContain(copy.status.online);
    expect(testId('ctz-status').getAttribute('data-online')).toBe('true');
  });

  it('reads OFF HOURS with the hours until Erik is back', () => {
    renderAt(OFF_HOURS_INSTANT);

    expect(testId('ctz-status').textContent).toContain(
      fillCopy(copy.status.offHours, { hours: 15 }),
    );
    expect(testId('ctz-status').getAttribute('data-online')).toBe('false');
  });

  it.each([
    ['a Saturday', '2026-01-17T15:00:00Z', 46],
    ['Christmas', '2026-12-25T15:00:00Z', 70],
    ['New Year', '2027-01-01T15:00:00Z', 70],
  ])('reads OFF HOURS at noon on %s', (_name, iso, hours) => {
    renderAt(new Date(iso));

    expect(testId('ctz-status').textContent).toContain(fillCopy(copy.status.offHours, { hours }));
    expect(testId('ctz-status').getAttribute('data-online')).toBe('false');
  });

  it('tells a visitor of the Portuguese page that Christmas is off hours', () => {
    vi.setSystemTime(new Date('2026-12-25T15:00:00Z'));

    render(<ContactTimezone copy={contactCopy[SITE_LOCALE.pt].timezone} />);

    expect(testId('ctz-status').textContent).toContain(
      'FORA DO HORÁRIO ·\u00a0volta em ~70h, envie mesmo assim',
    );
  });

  it('shows both clocks with seconds, one per zone', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-clock-erik').textContent).toBe('12:00:00');
    expect(testId('ctz-clock-you').textContent).toBe('16:00:00');
  });

  it('ticks the clocks every second while the panel is in view', () => {
    renderAt(ONLINE_INSTANT);

    act(() => {
      vi.advanceTimersByTime(3 * SECOND);
    });

    expect(testId('ctz-clock-erik').textContent).toBe('12:00:03');
    expect(testId('ctz-clock-you').textContent).toBe('16:00:03');
  });

  it('stops ticking while the tab is hidden and catches up when it returns', () => {
    renderAt(ONLINE_INSTANT);
    act(() => setVisibility('hidden'));

    act(() => {
      vi.advanceTimersByTime(30 * SECOND);
    });
    expect(testId('ctz-clock-erik').textContent).toBe('12:00:00');

    act(() => setVisibility('visible'));
    expect(testId('ctz-clock-erik').textContent).toBe('12:00:30');
  });

  it('keeps the live region silent on load and while the minute ticks over', () => {
    renderAt(ONLINE_INSTANT);
    const announce = testId('ctz-announce');
    expect(announce.getAttribute('role')).toBe('status');
    expect(announce.textContent).toBe('');

    act(() => {
      vi.advanceTimersByTime(MINUTE * 3);
    });
    expect(announce.textContent).toBe('');
  });

  it('announces the new zone and both local times, minutes only, when the zone changes', async () => {
    renderAt(ONLINE_INSTANT);
    const user = setupUser();
    const field = input();
    await user.clear(field);
    await user.type(field, 'tokyo{Enter}');

    const announce = testId('ctz-announce');
    expect(announce.textContent).toBe(
      fillCopy(copy.announce, { place: 'Japan', erik: '12:00', you: '00:00' }),
    );
    expect(announce.textContent).not.toMatch(/\d\d:\d\d:\d\d/);

    act(() => {
      vi.advanceTimersByTime(MINUTE * 2);
    });
    expect(announce.textContent).toBe(
      fillCopy(copy.announce, { place: 'Japan', erik: '12:00', you: '00:00' }),
    );
  });

  it('announces again when the same zone is picked a second time', async () => {
    renderAt(ONLINE_INSTANT);
    const user = setupUser();
    const field = input();
    await user.clear(field);
    await user.type(field, 'tokyo{Enter}');
    const first = testId('ctz-announce').firstChild;

    await user.clear(field);
    await user.type(field, 'tokyo{Enter}');

    expect(testId('ctz-announce').firstChild).not.toBe(first);
  });
});

describe('ContactTimezone location and overlap', () => {
  it('names the detected country and zone', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-place').textContent).toBe('Germany');
    expect(testId('ctz-youare').textContent).toBe(`${copy.location.youAre} Germany`);
    expect(testId('ctz-detected').textContent).toBe(
      fillCopy(copy.location.detectedAuto, { zone: 'Europe/Berlin' }),
    );
  });

  it('falls back to the city when the zone is not curated', () => {
    renderAt(ONLINE_INSTANT, 'Africa/Addis_Ababa');

    expect(testId('ctz-place').textContent).toBe('Addis Ababa');
  });

  it('lets a long zone name break after each slash, and nowhere inside a word first', () => {
    renderAt(ONLINE_INSTANT, 'America/North_Dakota/New_Salem');

    expect(screen.getByText(/America\/North_Dakota/).innerHTML).toContain(
      'America/<wbr>North_Dakota/<wbr>New_Salem',
    );
  });

  it('draws no visitor dot for a zone with no known place and still shows both times', () => {
    renderAt(ONLINE_INSTANT, 'Africa/Addis_Ababa');

    expect(document.querySelectorAll('.ctz-pin')).toHaveLength(1);
    expect(screen.queryByText(/^you · /)).not.toBeInTheDocument();
    expect(screen.getByText('18:00:00')).toBeInTheDocument();
  });

  it('states the overlap in hours and the range in the visitor time', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-overlap').textContent).toBe(
      `${fillCopy(copy.overlap.summary, { hours: contactHoursPhrase(copy.hours, 4) })}${copy.overlap.separator}${fillCopy(copy.overlap.range, { start: '14:00', end: '18:00' })}`,
    );
  });

  it('offers the async line when nothing overlaps', () => {
    renderAt(ONLINE_INSTANT, 'Asia/Tokyo');

    expect(testId('ctz-overlap').textContent).toBe(copy.overlap.none);
  });

  it('invents no value: every placeholder is filled and no number is NaN', () => {
    const { container } = renderAt(ONLINE_INSTANT);

    const text = container.textContent ?? '';
    expect(text, 'a visible {placeholder} means a copy key was not filled').not.toMatch(/\{\w+\}/);
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('undefined');
  });

  it('draws the three 24-cell rows and outlines the visitor current hour', () => {
    renderAt(ONLINE_INSTANT);

    for (const row of ['erik', 'you', 'both']) {
      const cells = within(testId(`ctz-row-${row}`)).getAllByTestId('ctz-cell');
      expect(cells).toHaveLength(HOURS_PER_ROW);
      expect(cells.filter((cell) => cell.hasAttribute('data-now'))).toHaveLength(1);
      expect(cells[16]?.hasAttribute('data-now')).toBe(true);
    }
    const both = within(testId('ctz-row-both')).getAllByTestId('ctz-cell');
    expect(
      both.flatMap((cell, hour) => (cell.getAttribute('data-on') === 'true' ? [hour] : [])),
    ).toEqual([14, 15, 16, 17]);
  });

  it('labels the 00/06/12/18/24 axis', () => {
    renderAt(ONLINE_INSTANT);

    expect(
      within(testId('ctz-axis'))
        .getAllByText(/^\d\d$/)
        .map((node) => node.textContent),
    ).toEqual(copy.axis);
  });

  it('keeps the hour rows out of the accessibility tree because the text says the same', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-rows').getAttribute('aria-hidden')).toBe('true');
  });
});
