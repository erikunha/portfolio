import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fillCopy } from '@/content/contact-phrases';
import {
  copy,
  MAP_NAME_PATTERN,
  MINUTE,
  ONLINE_INSTANT,
  renderAt,
  SECOND,
  testId,
} from './ContactTimezone.setup';

describe('ContactTimezone map', () => {
  it('is an image named with both places and the overlap', () => {
    renderAt(ONLINE_INSTANT);

    const map = screen.getByRole('img', { name: MAP_NAME_PATTERN });
    expect(map.tagName.toLowerCase()).toBe('svg');
    expect(map.getAttribute('aria-label')).toBe(
      fillCopy(copy.map.ariaLabel, {
        erikPlace: copy.map.erikPlace,
        place: 'Berlin / Germany',
        overlap: '4 hours',
      }),
    );
  });

  it('shows a label box for each pin with its code and local time', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-label-erik').textContent).toContain('erik ·\u00a0São Paulo');
    expect(testId('ctz-label-erik').textContent).toContain('12:00');
    expect(testId('ctz-label-you').textContent).toContain('you ·\u00a0Berlin');
    expect(testId('ctz-label-you').textContent).toContain('16:00');
  });

  it('draws a dashed route between distant pins', () => {
    renderAt(ONLINE_INSTANT);

    expect(testId('ctz-route').getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+ Q/);
  });

  it('keeps both pins and labels but draws no route when the visitor is near Erik', () => {
    renderAt(ONLINE_INSTANT, 'America/Sao_Paulo');

    expect(screen.queryByTestId('ctz-route')).toBeNull();
    expect(testId('ctz-pin-erik')).toBeTruthy();
    expect(testId('ctz-pin-you')).toBeTruthy();
    expect(testId('ctz-label-erik')).toBeTruthy();
    expect(testId('ctz-label-you')).toBeTruthy();
  });

  it('lights land by the solar hour: the lit layer is not empty at noon UTC', () => {
    renderAt(new Date('2026-01-15T12:00:00Z'));

    expect(testId('ctz-land-lit').getAttribute('d')?.length).toBeGreaterThan(0);
    expect(testId('ctz-land-dim').getAttribute('d')?.length).toBeGreaterThan(0);
  });

  it('recomputes the land only when the minute changes', () => {
    renderAt(ONLINE_INSTANT);
    const before = testId('ctz-land-lit').getAttribute('d');
    const lit = testId('ctz-land-lit');

    act(() => {
      vi.advanceTimersByTime(20 * SECOND);
    });
    expect(testId('ctz-land-lit')).toBe(lit);
    expect(lit.getAttribute('d')).toBe(before);

    act(() => {
      vi.advanceTimersByTime(4 * 60 * MINUTE);
    });
    expect(lit.getAttribute('d')).not.toBe(before);
  });
});

describe('ContactTimezone pins and the map box', () => {
  it('positions the pins against the land map alone, so stacked labels never shift them', () => {
    renderAt(ONLINE_INSTANT);

    const frame = testId('ctz-pin-erik').closest('.ctz-map-frame') as HTMLElement;

    expect(frame, 'the pins live in a frame that wraps only the drawing').not.toBeNull();
    expect(frame.querySelector('svg')).not.toBeNull();
    expect(frame.querySelector('[data-testid="ctz-pin-you"]')).not.toBeNull();
    expect(
      frame.querySelector('.ctz-labels'),
      'the labels sit outside the frame: below 24rem they flow under the map and would stretch it',
    ).toBeNull();
  });
});
