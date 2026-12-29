import { act, render, screen } from '@testing-library/react';
import { afterEach, assert, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { preloadCities } from './ContactTimezone.cities.fake';
import { ContactTimezoneLazy } from './ContactTimezoneLazy.client';

beforeEach(preloadCities);

const copy = contactCopy[SITE_LOCALE.en].timezone;

let observers: IntersectionObserverStub;
const loader = () => {
  const first = observers.instances[0];
  assert.isDefined(first);
  return first;
};
const STATIC_PANEL = <div>static map</div>;

const MODULE_LOAD_TIMEOUT_MS = 60_000;

beforeAll(async () => {
  await import('./ContactTimezone.client');
}, MODULE_LOAD_TIMEOUT_MS);

beforeEach(() => {
  observers = installIntersectionObserver();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ContactTimezoneLazy', () => {
  it('shows the server-rendered panel and loads nothing until the panel nears the viewport', () => {
    render(<ContactTimezoneLazy copy={copy}>{STATIC_PANEL}</ContactTimezoneLazy>);

    expect(screen.getByText('static map')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: copy.search.label })).toBeNull();
  });

  it('starts loading ahead of the viewport, not at its edge', () => {
    render(<ContactTimezoneLazy copy={copy}>{STATIC_PANEL}</ContactTimezoneLazy>);

    expect(loader().options?.rootMargin).toMatch(/^\d+px$/);
    expect(Number.parseInt(loader().options?.rootMargin ?? '0', 10)).toBeGreaterThan(0);
  });

  it('swaps in the live panel once it nears the viewport and stops observing', async () => {
    render(<ContactTimezoneLazy copy={copy}>{STATIC_PANEL}</ContactTimezoneLazy>);

    const target = loader().observed[0];
    assert.isDefined(target);
    await act(async () => loader().intersect([{ target, isIntersecting: true }]));

    expect(await screen.findByRole('combobox', { name: copy.search.label })).toBeTruthy();
    expect(screen.queryByText('static map')).toBeNull();
    expect(loader().disconnected).toBe(true);
  });

  it('keeps the static panel while the live one has not loaded', async () => {
    render(<ContactTimezoneLazy copy={copy}>{STATIC_PANEL}</ContactTimezoneLazy>);

    const target = loader().observed[0];
    assert.isDefined(target);
    await act(async () => loader().intersect([{ target, isIntersecting: false }]));

    expect(screen.getByText('static map')).toBeTruthy();
  });

  it('loads at once when the browser has no IntersectionObserver', async () => {
    installIntersectionObserver({ supported: false });

    render(<ContactTimezoneLazy copy={copy}>{STATIC_PANEL}</ContactTimezoneLazy>);

    expect(await screen.findByRole('combobox', { name: copy.search.label })).toBeTruthy();
  });
});
