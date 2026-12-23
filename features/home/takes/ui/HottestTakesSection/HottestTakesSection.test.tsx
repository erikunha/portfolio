import { getByRole } from '@testing-library/dom';
import { render, within } from '@testing-library/react';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { readComponentsCss } from '@/__tests__/helpers/components-css';
import { declValue, rulesWithSelector } from '@/__tests__/helpers/css-rules';
import { hottestTakes } from '@/content/hottest-takes';
import { SITE_LOCALE } from '@/content/site-locale';
import { HottestTakesSection } from './HottestTakesSection';

function renderOpinions() {
  return render(<HottestTakesSection locale={SITE_LOCALE.en} defer />).container;
}

describe('home opinions', () => {
  it('shows a visible Opinions name outside the decorative icon box', () => {
    const { container } = render(<HottestTakesSection locale={SITE_LOCALE.en} defer />);
    const heading = getByRole(container, 'heading', { level: 2, name: 'Opinions' });
    expect(heading.textContent).toContain('Opinions');
    expect(heading.textContent).toContain('CAT ~/HOTTEST_TAKES.MD');
    const visibleLabel = heading.querySelector('.module-name');
    expect(visibleLabel?.textContent).toBe('Opinions');
    expect(visibleLabel?.closest('[aria-hidden="true"]')).toBeNull();
    expect(heading.querySelector('.sr-only')).toBeNull();
  });

  it('keeps opinions component rules from targeting the screen-reader-only utility', () => {
    // behavioral-test-allow: CSS selectors define the screen-reader utility isolation contract.
    const stylesheet = readComponentsCss();
    parse(stylesheet).walkRules((rule) => {
      if (rule.selector.includes('#sec-hottest-takes')) {
        expect(rule.selector).not.toContain('.sr-only');
      }
    });
  });

  it('shows exactly five ordered takes with readable headings and sequential numbers', () => {
    const container = renderOpinions();
    const items = within(within(container).getAllByRole('list')[0] as HTMLElement).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(5);
    expect(
      Array.from(
        items,
        (item) => within(item).getByRole('heading', { level: 3 }).firstElementChild?.textContent,
      ),
    ).toEqual(['ARCH', 'MFE', 'TEST', 'AI', 'DATA']);
    expect(Array.from(items, (item) => item.firstElementChild?.textContent)).toEqual([
      '01.',
      '02.',
      '03.',
      '04.',
      '05.',
    ]);
    expect(within(container).getByRole('heading', { name: 'Opinions' })?.textContent).toContain(
      'Opinions',
    );
    expect(container.textContent).toContain(
      'Playwright and WireMock flows told me whether payments were at risk.',
    );
    expect(items[3]?.textContent).toContain(
      'Spec-first is the only disciplined way to ship with LLMs and agents.',
    );
    expect(items[3]?.textContent).toContain(
      'a corpus graded in CI against the live model decides whether a model change goes live.',
    );
    expect(items[4]?.textContent).toContain(
      'Cut backend response time by 95% before you reach for a cache.',
    );
    expect(items[4]?.textContent).toContain('from about 40 seconds to under 2');
  });

  it('nests both unknowns groups inside the same deferred section', () => {
    const container = renderOpinions();
    expect(within(container).getAllByRole('region')).toHaveLength(1);
    expect(container.querySelectorAll('section')).toHaveLength(1);
    const section = within(container).getByRole('region', { name: 'Opinions' });
    expect(section?.getAttribute('data-cv-defer')).toBe('true');
    const groups = section?.querySelectorAll('.opinions-unknowns > div');
    expect(groups).toHaveLength(2);
    expect(within(groups?.[0] as HTMLElement).getByRole('heading', { level: 3 })?.textContent).toBe(
      "# things i'm actively learning",
    );
    expect(within(groups?.[1] as HTMLElement).getByRole('heading', { level: 3 })?.textContent).toBe(
      "# things i've chosen not to specialize in (yet)",
    );
    expect(within(groups?.[0] as HTMLElement).getAllByRole('listitem')).toHaveLength(5);
    const notSpecializing = within(groups?.[1] as HTMLElement).getAllByRole('listitem');
    expect(notSpecializing.map((item) => item.textContent)).toEqual([
      expect.stringContaining('mobile native'),
      expect.stringContaining('chasing the framework wars'),
    ]);
    expect(container.querySelector('#sec-unknowns')).toBeNull();
    expect(groups?.[0]?.querySelectorAll('.opinions-context')).toHaveLength(3);
    expect(groups?.[1]?.querySelectorAll('.opinions-context')).toHaveLength(2);
  });

  it('retains the canonical DS opinion for documentation and closes the home list with a link to it', () => {
    const opinion = hottestTakes[SITE_LOCALE.en].find((take) => take.category === 'DS');
    expect(opinion).toMatchObject({
      num: '07.',
      placement: 'docs',
      order: 7,
      thesis: 'Framework-agnostic design systems lose unless the contract is shipping, not theory.',
    });
    expect(opinion?.body).toContain('Stencil at Betsson worked because Angular, React, and Ember');
    const container = renderOpinions();
    expect(container.textContent).not.toContain(opinion?.thesis);
    expect(hottestTakes[SITE_LOCALE.en]).toHaveLength(6);
    const link = within(container).getByRole('link', {
      name: 'the design-system opinion lives in the design system docs',
    });
    expect(link?.getAttribute('href')).toBe('/design-system#opinion-07');
    expect(link?.textContent).toContain(
      'the design-system opinion lives in the design system docs',
    );
  });

  it('announces the closing link without the decorative arrow, and keeps the arrow on screen', () => {
    const { container } = render(<HottestTakesSection locale={SITE_LOCALE.en} defer />);
    const link = getByRole(container, 'link', {
      name: 'the design-system opinion lives in the design system docs',
    });
    expect(link.textContent).toContain('→');
  });

  it('keeps the section command label inline with the name, the tag neutral and the parenthetical in body colour', () => {
    // behavioral-test-allow: the opinions layout contract lives in the shipped stylesheet; jsdom has no layout engine
    const stylesheet = parse(readComponentsCss());
    const headerCommand = rulesWithSelector(
      stylesheet,
      '#sec-hottest-takes > header h2 > span:last-child',
    );
    expect(headerCommand).toHaveLength(1);
    expect(declValue(headerCommand[0], 'margin-left')).toBeUndefined();
    const tag = rulesWithSelector(stylesheet, '.opinions-take h3 > span');
    expect(declValue(tag[0], 'color')).toBe('var(--color-text-secondary)');
    const context = rulesWithSelector(stylesheet, '.opinions-context');
    expect(declValue(context[0], 'color')).toBe('var(--color-text)');
  });
});
