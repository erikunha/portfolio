import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { About } from './About';

describe('About single column', () => {
  for (const locale of Object.values(SITE_LOCALE)) {
    it(`${locale}: every panel is a direct child of one stack, whoami first and the stack list second`, () => {
      const { container } = render(<About locale={locale} />);
      const stacks = container.querySelectorAll('.about-stack');
      expect(stacks).toHaveLength(1);
      expect(container.querySelector('.about-col, .about-grid')).toBeNull();
      const children = [...(stacks[0]?.children ?? [])];
      expect(children.every((child) => child.classList.contains('panel'))).toBe(true);
      expect(children).toHaveLength(5);
      expect(children[0]?.querySelector('.ab-prose')).not.toBeNull();
      expect(children[1]?.classList.contains('ab-stack')).toBe(true);
    });
  }
});
