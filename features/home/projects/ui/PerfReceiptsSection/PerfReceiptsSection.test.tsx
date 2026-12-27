import { render, within } from '@testing-library/react';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { readComponentsCss } from '@/__tests__/helpers/components-css';
import { declValue, rulesWithSelector } from '@/__tests__/helpers/css-rules';
import { SITE_LOCALE } from '@/content/site-locale';

async function renderSection(): Promise<HTMLElement> {
  const { PerfReceiptsSection } = await import('./PerfReceiptsSection');
  return render(<PerfReceiptsSection locale={SITE_LOCALE.en} />).container;
}

describe('PerfReceiptsSection hero data-featured variant', () => {
  it('renders the six approved non-repeated metrics with company and context', async () => {
    const doc = await renderSection();
    const rows = within(doc).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.querySelector('[data-receipt-metric]')?.textContent)).toEqual([
      'API_LATENCY',
      'BUNDLE_CSS',
      'INITIAL_LOAD',
      'CONVERSION',
      'RELEASE_TIME',
      'LCP',
    ]);
    expect(doc.textContent).toContain('40s → <2s');
    expect(doc.textContent).toContain('2,544 → 1,308ms');
    for (const row of rows) {
      expect(row.querySelector('.receipt-company')?.textContent).toMatch(/@\s*\S/);
      expect(row.querySelector('.receipt-context')?.textContent?.length).toBeGreaterThan(15);
    }
  });
  it('adds data-featured attribute to the hero delta value', async () => {
    const doc = await renderSection();
    const featured = doc.querySelector('[data-featured]');
    expect(featured).not.toBeNull();
  });

  it('renders exactly one element with data-featured', async () => {
    const doc = await renderSection();
    const featured = doc.querySelectorAll('[data-featured]');
    expect(featured.length).toBe(1);
  });

  it('non-hero delta elements do not carry data-featured', async () => {
    const doc = await renderSection();
    const nonFeaturedDeltas = doc.querySelectorAll('[data-delta]:not([data-featured])');
    expect(nonFeaturedDeltas.length).toBeGreaterThan(0);
  });
});

describe('PerfReceiptsSection receipts anchor', () => {
  it('puts the nested receipts anchor on the heading, which names itself', async () => {
    const doc = await renderSection();
    const target = within(doc).getByRole('heading', { level: 3 });
    expect(target).toHaveAttribute('id', 'sec-perf-receipts');
    expect(target?.tagName).toBe('H3');
    expect(target?.textContent?.length).toBeGreaterThan(0);
  });
});

describe('PerfReceiptsSection: receipt value layout', () => {
  it('keeps a receipt value on one line once the list is wide enough for columns', () => {
    // behavioral-test-allow: the receipt row contract lives in the shipped stylesheet; jsdom has no layout engine
    const stylesheet = parse(readComponentsCss());
    const columnRules: string[] = [];
    stylesheet.walkAtRules('container', (atRule) => {
      if (!atRule.params.startsWith('receipts (min-width')) return;
      atRule.walkRules('.receipt-value', (rule) => {
        columnRules.push(declValue(rule, 'white-space') ?? '');
      });
    });
    expect(columnRules).toEqual(['nowrap']);
  });

  it('lays the rows out by the width of the list, with the value column in both wide layouts', () => {
    // behavioral-test-allow: the receipt row contract lives in the shipped stylesheet; jsdom has no layout engine
    const stylesheet = parse(readComponentsCss());
    const containers = rulesWithSelector(stylesheet, '.project-receipts')
      .map((rule) => declValue(rule, 'container'))
      .filter((value) => value !== undefined);
    expect(containers).toEqual(['receipts / inline-size']);

    const templates: string[] = [];
    stylesheet.walkAtRules('container', (atRule) => {
      if (!atRule.params.startsWith('receipts (min-width')) return;
      atRule.walkRules('.project-receipts li', (rule) => {
        templates.push((declValue(rule, 'grid-template-columns') ?? '').replace(/\s+/g, ' '));
      });
    });
    expect(templates).toEqual([
      'var(--receipt-metric-width) var(--receipt-value-width) minmax(0, 1fr)',
      'var(--receipt-metric-width) var(--receipt-value-width) var(--receipt-company-width) minmax(0, 1fr)',
    ]);
  });

  it('still wraps a receipt value in the narrow two-column row', () => {
    // behavioral-test-allow: the receipt row contract lives in the shipped stylesheet; jsdom has no layout engine
    const stylesheet = parse(readComponentsCss());
    const narrowValue = rulesWithSelector(stylesheet, '.receipt-value')[0];
    expect(declValue(narrowValue, 'overflow-wrap')).toBe('anywhere');
    expect(declValue(narrowValue, 'white-space')).toBeUndefined();
  });
});
