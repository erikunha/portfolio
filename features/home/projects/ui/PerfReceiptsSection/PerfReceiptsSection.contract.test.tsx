import { render as renderComponent, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { projectReceipts, receiptsHeading } from '@/content/perf-receipts';
import { SITE_LOCALE } from '@/content/site-locale';

describe('Projects nested performance receipts', () => {
  async function render() {
    const { ProjectsSection } = await import('@/features/home/projects/ui/ProjectsSection');
    return renderComponent(<ProjectsSection locale={SITE_LOCALE.en} />).container;
  }

  it('renders the receipts heading inside the single Projects module', async () => {
    const container = await render();
    expect(
      within(within(container).getByRole('region')).getByRole('heading', { name: receiptsHeading })
        .textContent,
    ).toBe(receiptsHeading);
    expect(within(container).getAllByRole('region')).toHaveLength(1);
    expect(container.querySelectorAll('section')).toHaveLength(1);
    expect(container.querySelector('.project-receipts section')).toBeNull();
  });

  it('renders exactly the six selected receipts in canonical order', async () => {
    const container = await render();
    const items = within(within(container).getAllByRole('list')[1] as HTMLElement).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(6);
    expect(items.map((item) => item.querySelector('[data-receipt-metric]')?.textContent)).toEqual(
      projectReceipts(SITE_LOCALE.en).map((receipt) => receipt.metric),
    );
  });

  it('features only the first receipt and its canonical display value', async () => {
    const container = await render();
    const featured = container.querySelectorAll('[data-featured]');
    expect(featured).toHaveLength(1);
    expect(featured[0]?.closest('li')?.textContent).toContain(
      projectReceipts(SITE_LOCALE.en)[0]?.metric,
    );
    expect(featured[0]?.textContent).toBe(
      projectReceipts(SITE_LOCALE.en)[0]?.displayValue ?? projectReceipts(SITE_LOCALE.en)[0]?.delta,
    );
  });

  it('renders display values or deltas from canonical content for every receipt', async () => {
    const container = await render();
    const values = Array.from(container.querySelectorAll('.project-receipts [data-delta]'));
    expect(values.map((value) => value.textContent)).toEqual(
      projectReceipts(SITE_LOCALE.en).map((receipt) => receipt.displayValue ?? receipt.delta),
    );
  });

  it('renders the company and context from content for every receipt', async () => {
    const container = await render();
    const items = within(within(container).getAllByRole('list')[1] as HTMLElement).getAllByRole(
      'listitem',
    );
    expect(items.map((item) => item.querySelector('.receipt-company')?.textContent)).toEqual(
      projectReceipts(SITE_LOCALE.en).map((receipt) => receipt.company),
    );
    expect(items.map((item) => item.querySelector('.receipt-context')?.textContent)).toEqual(
      projectReceipts(SITE_LOCALE.en).map((receipt) => receipt.note),
    );
  });

  it('keeps the receipts anchor nested below the project cards', async () => {
    const container = await render();
    const cards = container.querySelector('#sec-projects .projects-grid');
    expect(cards).not.toBeNull();
    const receipts = cards?.nextElementSibling;
    expect(receipts).toHaveClass('project-receipts');
    const anchor = within(receipts as HTMLElement).getByRole('heading', { name: receiptsHeading });
    expect(anchor.tagName).toBe('H3');
    expect(anchor).toHaveAttribute('id', 'sec-perf-receipts');
  });
});
