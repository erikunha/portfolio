import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SECTION_MENU_LINES } from '@/content/section-menu';
import { SECTION_REGISTRY } from '@/content/section-registry';

const PHONE_NAME_CELLS = 10;

describe('the phone name grid', () => {
  it('has a cell for every section in its two columns', () => {
    expect(SECTION_REGISTRY.length).toBeLessThanOrEqual(PHONE_NAME_CELLS);
  });
});

describe('the current place on the strip', () => {
  const sheet = readFileSync(
    join(process.cwd(), 'features/chrome/ui/SectionMenu/section-menu.css'),
    'utf8',
  ).replace(/\s+/g, ' ');

  it.each(SECTION_REGISTRY.map(({ id }) => id))('has a rule for %s', (id) => {
    expect(sheet).toContain(`.wm-item[data-sec="${id}"][aria-current]) .wm-clip[data-sec="${id}"]`);
  });
});

describe('the sentence about the measured numbers', () => {
  it.each(Object.values(SECTION_MENU_LINES['sec-live-metrics'] ?? {}))(
    'states no number of its own: %s',
    (sentence) => {
      expect(sentence).not.toMatch(/\d/);
    },
  );
});
