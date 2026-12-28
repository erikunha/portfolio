import { describe, expect, it } from 'vitest';
import { SECTION_MENU_LINES } from '@/content/section-menu';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { SITE_LOCALES } from '@/content/site-locale';
import { menuViewMarkup } from './view-markup';

describe('menu view markup', () => {
  it.each(SITE_LOCALES)('pictures and describes every registry section in %s', (locale) => {
    const markup = menuViewMarkup(locale);
    for (const { id } of SECTION_REGISTRY) {
      const line = SECTION_MENU_LINES[id]?.[locale];
      expect(line, id).toBeTruthy();
      expect(markup).toContain(line);
      expect(markup).toContain(`/menu-shots/none/${locale}/desktop/window/${id}.img`);
      expect(markup).toContain(`/menu-shots/none/${locale}/phone/window/${id}.img`);
      expect(markup).toContain(`/menu-shots/none/${locale}/desktop/strip/${id}.img`);
    }
  });

  it('keeps every picture lazy and without a name of its own', () => {
    const images = menuViewMarkup('en').match(/<img[^>]*>/g) ?? [];
    expect(images).toHaveLength(SECTION_REGISTRY.length * 2);
    for (const image of images) {
      expect(image).toContain('alt=""');
      expect(image).toContain('loading="lazy"');
    }
  });

  it('hides the picture links, which repeat the names, from assistive technology', () => {
    const links = menuViewMarkup('en').match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(SECTION_REGISTRY.length * 2);
    for (const link of links) expect(link).toContain('aria-hidden="true"');
  });
});

describe('the sentence about the measured section', () => {
  it.each([
    ['en', '95%', '100%', '95% eval pass rate. 100% of prompt injections refused.'],
    ['pt', '95%', '100%', '95% de acerto nas evals. 100% das injeções recusadas.'],
    ['en', '83%', '50%', '83% eval pass rate. 50% of prompt injections refused.'],
  ] as const)('states the live %s values %s and %s', (locale, passRate, refusalRate, sentence) => {
    expect(menuViewMarkup(locale, { passRate, refusalRate })).toContain(sentence);
  });

  it.each(SITE_LOCALES)('states no number without evaluation data in %s', (locale) => {
    const fallback = SECTION_MENU_LINES['sec-live-metrics']?.[locale] ?? '';
    expect(fallback).not.toMatch(/\d/);
    expect(menuViewMarkup(locale, null)).toContain(fallback);
  });
});
