import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FACT_SEPARATOR } from '@/content/fact-separator';
import { careerEntries, WORK_MODE_LABELS } from '@/content/git-log';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { GitLogContent } from './GitLogSection';

vi.mock('next/headers', () => ({
  headers: () => {
    throw new Error('Career must render without request headers');
  },
}));

const render = (locale: SiteLocale) => {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(GitLogContent({ locale }));
  return host;
};

const spoken = (node: Element): string => {
  const copy = node.cloneNode(true) as Element;
  for (const hidden of Array.from(copy.querySelectorAll('[aria-hidden="true"]'))) hidden.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
};

const seen = (node: Element): string => {
  const copy = node.cloneNode(true) as Element;
  for (const quiet of Array.from(copy.querySelectorAll('.sr-only'))) quiet.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
};

describe('career location and work mode', () => {
  for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
    it(`keeps pin, place, middle dot, mode icon and mode in one unit in ${locale}`, () => {
      const rows = Array.from(render(locale).querySelectorAll('ol > li'));
      const entries = careerEntries(locale);
      expect(rows).toHaveLength(entries.length);
      rows.forEach((row, index) => {
        const entry = entries[index];
        const label = WORK_MODE_LABELS[locale][entry?.workMode ?? 'remote'];
        const units = row.querySelectorAll('.career-location');
        expect(units).toHaveLength(1);
        const unit = units[0] as Element;
        expect(row.querySelector('.career-place')?.textContent?.trim()).toBe(entry?.displayPlace);
        expect(row.querySelector('.career-mode')?.textContent?.trim()).toBe(label);
        expect(unit.querySelectorAll('.career-place svg')).toHaveLength(1);
        expect(unit.querySelectorAll('.career-mode svg')).toHaveLength(1);
        const separator = unit.querySelector('.career-separator');
        expect(separator?.getAttribute('aria-hidden')).toBe('true');
        expect(separator?.textContent).toBe(FACT_SEPARATOR);
        expect(seen(unit)).toBe(`${entry?.displayPlace}${FACT_SEPARATOR}${label}`);
      });
    });

    it(`reads the place, a comma and the mode to assistive technology in ${locale}`, () => {
      const rows = Array.from(render(locale).querySelectorAll('ol > li'));
      const entries = careerEntries(locale);
      rows.forEach((row, index) => {
        const entry = entries[index];
        const label = WORK_MODE_LABELS[locale][entry?.workMode ?? 'remote'];
        const unit = row.querySelector('.career-location') as Element;
        expect(spoken(unit)).toBe(`${entry?.displayPlace}, ${label}`);
        expect(unit.querySelector('.sr-only')?.textContent).toBe(
          `${entry?.displayPlace}, ${label}`,
        );
        expect(unit.querySelectorAll('.sr-only')).toHaveLength(1);
      });
    });

    it(`hides every location and mode icon from assistive technology in ${locale}`, () => {
      const icons = Array.from(render(locale).querySelectorAll('.career-location svg'));
      expect(icons).toHaveLength(careerEntries(locale).length * 2);
      for (const icon of icons) {
        expect(icon.getAttribute('aria-hidden')).toBe('true');
        expect(icon.getAttribute('focusable')).toBe('false');
        expect(icon.querySelector('title')).toBeNull();
        expect(icon.textContent).toBe('');
      }
    });
  }

  it('picks a different mode icon for each of the three modes', () => {
    const host = render(SITE_LOCALE.en);
    const shapes = new Map<string, string>();
    for (const row of Array.from(host.querySelectorAll('ol > li'))) {
      const mode = row.querySelector('.career-mode');
      shapes.set(mode?.textContent?.trim() ?? '', mode?.querySelector('svg')?.innerHTML ?? '');
    }
    expect(Array.from(shapes.keys()).sort()).toEqual(['hybrid', 'on-site', 'remote']);
    expect(new Set(shapes.values()).size).toBe(3);
  });

  it('reads Canada as a place and remote as its mode, with no parenthetical', () => {
    const en = render(SITE_LOCALE.en);
    const row = Array.from(en.querySelectorAll('ol > li'))[2] as Element;
    expect(spoken(row.querySelector('.career-location') as Element)).toBe('Canada, remote');
    expect(en.textContent).not.toContain('(Remote)');
    const pt = Array.from(render(SITE_LOCALE.pt).querySelectorAll('ol > li'))[2] as Element;
    expect(spoken(pt.querySelector('.career-location') as Element)).toBe('Canadá, remoto');
  });
});
