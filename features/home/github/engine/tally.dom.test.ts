import { describe, expect, it } from 'vitest';
import type { CityPull } from '@/features/home/github/model/city-snapshot';
import { tally } from './tally';

const pull = (number: number, day: string, category: CityPull['category']): CityPull => ({
  repo: 'portfolio',
  number,
  size: 1,
  files: 1,
  commits: 1000,
  day,
  category,
  title: null,
  open: false,
});

const merged = [
  pull(1, '2026-05-02', 'fix'),
  pull(2, '2026-07-03', 'feature'),
  pull(3, '2026-07-04', 'fix'),
];

const barsOf = (scope: Element) => [...scope.getElementsByTagName('li')];

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

const UNTIL = '2026-09-15';
const CHECKS = 6;
const MAY_TO_SEPTEMBER = MONTHS.slice(4, 9);

const SERVED = ['3', '3,000', '6', '2'];

const scene = (months: readonly string[] = MAY_TO_SEPTEMBER) => {
  const scope = document.createElement('div');
  scope.innerHTML = `<p class="github-city-total"><b>3</b></p><dl><dd>3,000</dd><dd>6</dd><dd>2</dd><dd>1</dd></dl>
    <ol aria-label="months">${months
      .map((month) => `<li><span>${month}</span></li>`)
      .join('')}</ol>`;
  return scope;
};

const figuresOf = (scope: Element) =>
  [...scope.getElementsByTagName('b'), ...scope.getElementsByTagName('dd')].slice(0, 4);

const texts = (scope: Element) =>
  figuresOf(scope).map((node) => (node.getElementsByTagName('span')[0] ?? node).textContent);

const served = (scope: Element) => figuresOf(scope).map((node) => node.firstChild?.textContent);

const copies = (scope: Element) =>
  [...scope.getElementsByTagName('span')].filter((span) => 'tally' in span.dataset);

const shares = (scope: Element) =>
  barsOf(scope).map((bar) => [bar.style.getPropertyValue('--now'), bar.hasAttribute('data-empty')]);

const raised = (scope: Element) =>
  barsOf(scope)
    .filter((bar) => Number(bar.style.getPropertyValue('--now')) > 0)
    .map((bar) => bar.textContent);

const empty = (scope: Element) =>
  barsOf(scope)
    .filter((bar) => bar.hasAttribute('data-empty'))
    .map((bar) => bar.textContent);

describe('the month bars', () => {
  it('raise the bar of the month a pull request was merged in', () => {
    const scope = scene();
    tally(scope, { merged, checks: CHECKS }, 'en-US', UNTIL)(1);
    expect(raised(scope)).toEqual(['May']);
    expect(empty(scope)).toEqual(['Jun', 'Jul', 'Aug', 'Sep']);
  });

  it('stay under their own names in a year that crosses a new year', () => {
    const scope = scene(['Nov', 'Dec', 'Jan', 'Feb', 'Mar']);
    const pulls = [pull(1, '2026-11-09', 'fix'), pull(2, '2027-02-02', 'fix')];
    const pending = pull(3, '2027-03-01', 'fix');
    tally(
      scope,
      { merged: [...pulls, pending], checks: CHECKS },
      'en-US',
      '2027-03-15',
    )(pulls.length);
    expect(raised(scope)).toEqual(['Nov', 'Feb']);
    expect(empty(scope)).toEqual(['Dec', 'Jan', 'Mar']);
  });
});

describe('the numbers beside the city', () => {
  it('count only the pull requests whose buildings stand', () => {
    const scope = scene();
    tally(scope, { merged, checks: CHECKS }, 'en-US', UNTIL)(1);
    expect(texts(scope)).toEqual(['1', '1,000', '2', '1']);
    expect(raised(scope)).toEqual(['May']);
    expect(shares(scope)[0]).toEqual(['0.5', false]);
  });

  it('leave the served text alone and keep the running copy from a screen reader', () => {
    const scope = scene();
    tally(scope, { merged, checks: CHECKS }, 'en-US', UNTIL)(1);
    expect(served(scope)).toEqual(SERVED);
    expect(copies(scope).map((copy) => copy.getAttribute('aria-hidden'))).toEqual(
      Array.from({ length: 4 }, () => 'true'),
    );
  });

  it('end on the served figures with no copy and no running bar', () => {
    const scope = scene();
    const count = tally(scope, { merged, checks: CHECKS }, 'en-US', UNTIL);
    count(1);
    count(merged.length);
    expect(served(scope)).toEqual(SERVED);
    expect(copies(scope)).toEqual([]);
    expect(barsOf(scope).map((bar) => bar.style.getPropertyValue('--now'))).toEqual(
      Array.from({ length: 5 }, () => ''),
    );
  });

  it('keep figures and month shares in step across jumps, repeats and rewinds', () => {
    const scope = scene();
    const count = tally(scope, { merged, checks: CHECKS }, 'en-US', UNTIL);
    count(2);
    count(2);
    expect(texts(scope)).toEqual(['2', '2,000', '4', '1']);
    expect(raised(scope)).toEqual(['May', 'Jul']);
    count(3);
    count(1);
    expect(texts(scope)).toEqual(['1', '1,000', '2', '1']);
    expect(raised(scope)).toEqual(['May']);
    count(0);
    expect(texts(scope)).toEqual(['0', '0', '0', '0']);
    expect(raised(scope)).toEqual([]);
    count(2);
    expect(texts(scope)).toEqual(['2', '2,000', '4', '1']);
    expect(shares(scope)[2]).toEqual(['0.5', false]);
  });

  it('settle directly at the served figures with empty months for zero pulls', () => {
    const scope = scene();
    const count = tally(scope, { merged: [], checks: 0 }, 'en-US', UNTIL);
    count(0);
    expect(copies(scope)).toEqual([]);
    expect(empty(scope)).toEqual(MAY_TO_SEPTEMBER);
  });

  it('write nothing without a scene to write in', () => {
    expect(() => tally(null, { merged, checks: CHECKS }, 'en-US', UNTIL)(2)).not.toThrow();
  });
});
