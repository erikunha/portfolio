import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { githubCity } from '@/content/github-city';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installResizeObserver } from '@/tests/support/resize-observer';
import { installFakeWebgl } from '@/tests/support/webgl';
import { CityCanvas } from './CityCanvas.client';

const ON_STAGE = { width: 800, height: 350 };

const file = {
  until: '2026-07-09',
  repos: ['portfolio'],
  checks: [5],
  items: [[7, 10, 2, '2026-05-02', 1, 'Seven', 0, 0, 1]],
};
const answer = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
const show = () => {
  const view = render(
    <CityCanvas locale={SITE_LOCALE.en} how={githubCity.en.how} version="2026-05-02-abc" />,
  );
  const range = screen.getByRole('slider', { name: githubCityCanvas.en.step });
  return { ...view, range, root: range.closest<HTMLElement>('.city-canvas') };
};

let sight: ReturnType<typeof installIntersectionObserver>;

beforeEach(() => {
  installFakeWebgl(ON_STAGE);
  sight = installIntersectionObserver();
  installResizeObserver();
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('city picture island', () => {
  it('reads the data once, draws it, and stops on the way out', async () => {
    answer(file);
    const { unmount, range } = show();
    await waitFor(() =>
      expect(range.getAttribute('aria-valuetext')).toBe('#7 May 2, 1 file · 10 lines'),
    );
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/city/2026-05-02-abc', {
      signal: expect.any(AbortSignal),
    });
    const watching = sight.latest();
    unmount();
    expect(watching.disconnected).toBe(true);
  });

  it('shows the list of a new version that arrives without a remount', async () => {
    answer(file);
    const { rerender, range } = show();
    await waitFor(() =>
      expect(range.getAttribute('aria-valuetext')).toBe('#7 May 2, 1 file · 10 lines'),
    );
    answer({ ...file, items: [[8, 10, 2, '2026-05-03', 1, 'Eight', 0, 0, 1]] });
    rerender(
      <CityCanvas locale={SITE_LOCALE.en} how={githubCity.en.how} version="2026-05-03-def" />,
    );
    await waitFor(() =>
      expect(range.getAttribute('aria-valuetext')).toBe('#8 May 3, 1 file · 10 lines'),
    );
  });

  it('keeps the step control off until the list arrives, and says Enter opens', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const { range } = show();
    expect(range.hasAttribute('disabled')).toBe(true);
    expect(range.getAttribute('aria-label')).toContain('Enter');
  });

  it.each([
    ['the request fails', file, 500],
    ['the list is missing', { until: file.until }, 200],
    ['a day is unreadable', { ...file, until: 'soon' }, 200],
  ])('leaves no picture when %s', async (_, body, status) => {
    answer(body, status);
    const { root, range } = show();
    await waitFor(() => expect(root?.dataset['city']).toBe('none'));
    expect(range.hasAttribute('aria-valuetext')).toBe(false);
  });

  it('adds the camera controls in the page language once it draws, and takes them away', async () => {
    answer(file);
    const words = githubCityCanvas.pt;
    const { unmount } = render(
      <CityCanvas locale={SITE_LOCALE.pt} how={githubCity.pt.how} version="2026-05-02-abc" />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    const closer = await screen.findByRole('button', { name: words.closer });
    const surface = screen.getByRole('application', { name: words.city });
    expect(surface.getAttribute('tabindex')).toBe('0');
    expect(surface).toHaveAccessibleDescription(githubCity.pt.how);
    expect(surface.getAttribute('aria-describedby')).toBe(screen.getByText(githubCity.pt.how).id);
    expect(
      screen.getByRole('button', { name: 'portfolio: 1 pull request integrado' }),
    ).toBeTruthy();
    unmount();
    expect(closer.isConnected).toBe(false);
  });
});
