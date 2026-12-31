import { act, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { githubCity } from '@/content/github-city';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { SITE_LOCALE } from '@/content/site-locale';
import type { CityPull, CitySnapshot } from '@/features/home/github/model/city-snapshot';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { GithubContent, GithubSection, LATEST_LIMIT } from './GithubSection';

const pull = (number: number, over: Partial<CityPull> = {}): CityPull => ({
  repo: 'portfolio',
  number,
  size: 1,
  files: 1,
  commits: 100,
  day: '2026-05-02',
  category: 'feature',
  title: `Change ${number}`,
  open: false,
  ...over,
});

const older = Array.from({ length: LATEST_LIMIT }, (_, index) => pull(index + 1));

const snapshot: CitySnapshot = {
  until: '2026-07-09',
  checks: { portfolio: 1000 * (LATEST_LIMIT + 2) },
  pulls: [
    ...older,
    pull(50, { day: '2026-07-01', category: 'fix', title: null }),
    pull(51, { day: '2026-07-08', category: 'fix' }),
    pull(90, { open: true, commits: 7, title: 'Still going' }),
  ],
};
const merged = LATEST_LIMIT + 2;

const content = (locale: 'en' | 'pt', data: CitySnapshot = snapshot) =>
  within(render(<GithubContent locale={locale} snapshot={data} version="v" />).container);

const visibleRange = (text: string) => (_: string, element: Element | null) =>
  element?.getAttribute('aria-hidden') === 'true' && element.textContent === text;

const listed = (view: ReturnType<typeof content>, name: string) =>
  within(view.getByRole('list', { name })).getAllByRole('listitem');

let sight: ReturnType<typeof installIntersectionObserver>;

beforeEach(() => {
  sight = installIntersectionObserver();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitHub section content', () => {
  it('states each total next to its label, counting merged pull requests', () => {
    const view = content(SITE_LOCALE.en);
    const pairs = view
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(pairs).toEqual([
      ['commits', (merged * 100).toLocaleString('en-US')],
      ['checks run', (merged * 1000).toLocaleString('en-US')],
      ['fixes', '2'],
      ['lines changed', String(merged)],
    ]);
    expect(view.getByText(String(merged), { selector: 'b' }).parentElement?.textContent).toBe(
      `${merged} pull requests`,
    );
  });

  it.each([
    [SITE_LOCALE.en, 'lines added', '+1,234,567', 'lines removed', '-654,321'],
    [SITE_LOCALE.pt, 'linhas adicionadas', '+1.234.567', 'linhas removidas', '-654.321'],
  ] as const)(
    'shows both sides of the merged diff across repositories (%s)',
    (locale, added, up, removed, down) => {
      const view = content(locale, {
        ...snapshot,
        additions: 1234567,
        pulls: [
          pull(1, { size: 1234567 }),
          pull(1, { repo: 'other', size: 654321 }),
          pull(2, { open: true, size: 999 }),
        ],
      });
      const terms = view.getAllByRole('term');
      expect(
        terms.slice(3).map((term) => [term.textContent, term.nextElementSibling?.textContent]),
      ).toEqual([
        [added, up],
        [removed, down],
      ]);
      expect(listed(view, githubCity[locale].openTitle)).toHaveLength(1);
    },
  );

  it('shows each month count, and keeps the pull requests for a screen reader', () => {
    const view = content(SITE_LOCALE.en);
    const [count] = listed(view, `${githubCity.en.monthsTitle}, none before May 2026`);
    expect(count?.lastElementChild?.textContent).toMatch(/^[0-9]+$/);
    expect(count?.closest('.sr-only')).toBeNull();
    for (const name of [githubCity.en.openTitle, githubCity.en.latestTitle]) {
      expect(view.getByRole('list', { name }).closest('.sr-only')).not.toBeNull();
    }
  });

  it('writes numbers the Portuguese way on /pt', () => {
    expect(
      content(SITE_LOCALE.pt).getByText((merged * 1000).toLocaleString('pt-BR')),
    ).toBeDefined();
  });

  it('starts the months at the first one with a pull request, and names their year', () => {
    const view = content(SITE_LOCALE.en);
    const months = listed(view, `${githubCity.en.monthsTitle}, none before May 2026`);
    expect(months.map((month) => month.textContent)).toEqual([
      `May 2026${LATEST_LIMIT}`,
      'Jun 20260',
      'Jul 2026 to 92',
    ]);
    expect(months.map((month) => month.hasAttribute('data-partial'))).toEqual([false, false, true]);
  });

  it('tells two months of one name apart, and claims no empty month before a cut one', () => {
    const data = { until: '2026-07-09', checks: {}, pulls: [pull(1, { day: '2025-07-11' })] };
    const months = listed(content(SITE_LOCALE.pt, data), githubCity.pt.monthsTitle);
    expect(months).toHaveLength(13);
    expect(months.at(0)?.textContent).toBe('jul 2025 desde 101');
    expect(months.at(-1)?.textContent).toBe('jul 2026 até 90');
  });

  it.each([
    [
      SITE_LOCALE.en,
      'What I builtlast year.',
      'Aug / 2025 - Aug / 2026',
      'Merged from August 11, 2025 to August 10, 2026.',
    ],
    [
      SITE_LOCALE.pt,
      'O que construíno último ano.',
      'Ago / 2025 - Ago / 2026',
      'Integrados de 11 de agosto de 2025 a 10 de agosto de 2026.',
    ],
  ])('writes both ends of the year from the data (%s)', (locale, headline, shown, spoken) => {
    const view = content(locale, { ...snapshot, until: '2026-08-10' });
    expect(view.getByRole('heading').textContent).toBe(headline);
    expect(view.getByText(visibleRange(shown)).className).toBe('');
    expect(view.getByText(spoken).className).toBe('sr-only');
    expect(view.getByRole('link').getAttribute('href')).toContain('merged:2025-08-11..2026-08-10');
  });

  it.each([
    [SITE_LOCALE.en, 'Jan / 2026 - Dec / 2026'],
    [SITE_LOCALE.pt, 'Jan / 2026 - Dez / 2026'],
  ])('names one year twice when the window starts in January (%s)', (locale, shown) => {
    const view = content(locale, { ...snapshot, until: '2026-12-31' });
    expect(view.getByText(visibleRange(shown)).className).toBe('');
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'keeps the closing day of a part month out of sight and in the description (%s)',
    (locale) => {
      const view = content(locale);
      const note = view.getByText(githubCity[locale].to(snapshot.until));
      expect(note.classList.contains('sr-only')).toBe(true);
    },
  );

  it('lists the newest merged pull requests, up to the limit', () => {
    const rows = listed(content(SITE_LOCALE.en), githubCity.en.latestTitle);
    expect(rows).toHaveLength(LATEST_LIMIT);
    expect(rows.slice(0, 2).map((row) => row.textContent)).toEqual(['#51 Change 51', '#50 ']);
  });

  it('lists the open ones apart', () => {
    const rows = listed(content(SITE_LOCALE.en), githubCity.en.openTitle);
    expect(rows.map((row) => row.textContent)).toEqual(['#90 Still going']);
  });

  it('leaves the open list out when nothing is open', () => {
    const view = content(SITE_LOCALE.en, { ...snapshot, pulls: older });
    expect(view.queryByRole('list', { name: githubCity.en.openTitle })).toBeNull();
  });

  it('marks titles as English on /pt, and lists a withheld one by its number alone', () => {
    const view = content(SITE_LOCALE.pt);
    expect(view.getByText('#90 Still going').closest('[lang]')?.getAttribute('lang')).toBe('en');
    const rows = listed(view, githubCity.pt.latestTitle);
    expect(rows[1]?.textContent).toBe('#50 ');
  });
});

describe('GitHub section', () => {
  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'is one named region with its heading and link in the server markup (%s)',
    (locale) => {
      const { container } = render(<GithubSection locale={locale} />);
      const region = within(container).getByRole('region', { name: /GitHub/ });
      expect(region.id).toBe('sec-github');
      expect(
        within(region)
          .getAllByRole('heading')
          .map((node) => node.tagName),
      ).toEqual(['H2', 'H3']);
      expect(
        within(region).getByRole('link', { name: new RegExp(githubCity[locale].link) }),
      ).toBeDefined();
    },
  );

  it('shows the snapshot it is given', () => {
    const edition = {
      version: '2027-02-10-aaaaaaaa',
      file: {
        since: '2026-02-11',
        until: '2027-02-10',
        repos: ['portfolio'],
        checks: [0],
        items: [],
      },
    };
    const view = within(
      render(<GithubSection locale={SITE_LOCALE.en} edition={edition} />).container,
    );
    expect(view.getByRole('link').getAttribute('href')).toContain('..2027-02-10');
  });

  it('mounts the picture in its stage once it comes near, readable and steppable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const { container } = render(
      <GithubContent locale={SITE_LOCALE.en} snapshot={snapshot} version="v" />,
    );
    const step = { name: githubCityCanvas.en.step };
    expect(within(container).queryByRole('slider', step)).toBeNull();
    const [host] = sight.latest().observed;
    if (!host) throw new Error('nothing waits for the section to come near');
    act(() => sight.intersectAll(host, true));
    expect(await within(container).findByRole('slider', step)).toBeDefined();
  });
});
