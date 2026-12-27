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
      expect(markup).toContain(`/menu-shots/${locale}/desktop/window/${id}.webp`);
      expect(markup).toContain(`/menu-shots/${locale}/phone/window/${id}.webp`);
      expect(markup).toContain(`/menu-shots/${locale}/desktop/strip/${id}.webp`);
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
});
