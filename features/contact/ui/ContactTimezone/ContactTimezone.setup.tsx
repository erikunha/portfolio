import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fire } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { messageStore } from '../ContactForm/messageStore';
import { preloadCities } from './ContactTimezone.cities.fake';
import { ContactTimezone } from './ContactTimezone.client';

const detected = vi.hoisted(() => ({ zone: 'Europe/Berlin', refused: '' }));

vi.mock('@/lib/timezone/zones', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/timezone/zones')>();
  return {
    ...actual,
    detectTimeZone: () => detected.zone,
    zoneOffsetMinutes: (zone: string, at: Date) => {
      if (zone === detected.refused) throw new RangeError(`Invalid time zone specified: ${zone}`);
      return actual.zoneOffsetMinutes(zone, at);
    },
  };
});

export { ContactTimezone, detected, preloadCities };

export const { timezone: copy } = contactCopy[SITE_LOCALE.en];
export const MAP_NAME_PATTERN = new RegExp(
  copy.map.ariaLabel.slice(0, copy.map.ariaLabel.indexOf('.')),
);
export const ONLINE_INSTANT = new Date('2026-01-15T15:00:00Z');
export const OFF_HOURS_INSTANT = new Date('2026-01-15T22:00:00Z');
export const SECOND = 1000;
export const MINUTE = 60_000;
export const HOURS_PER_ROW = 24;

export const testId = (id: string) => screen.getByTestId(id);
export const input = () => screen.getByRole('combobox', { name: copy.search.label });

export function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  fire(document, new Event('visibilitychange'));
}

const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');

function restoreVisibility() {
  if (visibilityDescriptor) {
    Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
  } else {
    Reflect.deleteProperty(document, 'visibilityState');
  }
}

export function renderAt(instant: Date, zone = 'Europe/Berlin') {
  detected.zone = zone;
  vi.setSystemTime(instant);
  return render(<ContactTimezone copy={contactCopy[SITE_LOCALE.en].timezone} />);
}

beforeEach(async () => {
  detected.refused = '';
  await preloadCities();
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  setVisibility('visible');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  act(() => messageStore.reset());
  restoreVisibility();
});
