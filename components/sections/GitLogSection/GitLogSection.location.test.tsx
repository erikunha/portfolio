import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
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

describe('career location and work mode', () => {
  for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
    it(`shows a pin with the place and a mode icon with the mode in ${locale}`, () => {
      const rows = Array.from(render(locale).querySelectorAll('ol > li'));
      const entries = careerEntries(locale);
      expect(rows).toHaveLength(entries.length);
      rows.forEach((row, index) => {
        const entry = entries[index];
        const place = row.querySelector('.career-place');
        const mode = row.querySelector('.career-mode');
        expect(place?.textContent?.trim()).toBe(`${entry?.displayPlace},`);
        expect(mode?.textContent?.trim()).toBe(
          WORK_MODE_LABELS[locale][entry?.workMode ?? 'remote'],
        );
        expect(place?.querySelectorAll('svg')).toHaveLength(1);
        expect(mode?.querySelectorAll('svg')).toHaveLength(1);
        expect(
          row.querySelector('.career-location')?.textContent?.replace(/\s+/g, ' ').trim(),
        ).toBe(`${entry?.displayPlace}, ${WORK_MODE_LABELS[locale][entry?.workMode ?? 'remote']}`);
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
    const text = render(SITE_LOCALE.en).textContent ?? '';
    expect(text).toContain('Canada, remote');
    expect(text).not.toContain('(Remote)');
    expect(render(SITE_LOCALE.pt).textContent).toContain('Canadá, remoto');
  });
});
