import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type AtRule, type Node, parse, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const STYLE_DIRS = ['app', 'components', 'design-system', 'features'];
const LAYOUT_PROPERTY =
  /^(display|grid|grid-template.*|grid-column|grid-row|grid-area|flex|flex-direction|flex-wrap|flex-basis|columns|column-count|white-space)$/;
const WIDENS = /min-width|width\s*>|<=?\s*width/;
const NO_FALLBACK_WITHOUT_CONTAINERS: readonly string[] = [
  'features/links/ui/links-cards.css: .links-watch { grid-template-columns } in @container (min-width: 37.5rem)',
  'features/links/ui/links-cards.css: .links-watch-actions { grid-column } in @container (min-width: 37.5rem)',
  'features/links/ui/links-cards.css: .links-watch-actions:has(> :nth-child(2)) { grid-template-columns } in @container (min-width: 37.5rem)',
  'features/links/ui/links-cards.css: .links-playlists { grid-template-columns } in @container (min-width: 37.5rem)',
  'features/home/footer/ui/footer.css: .footer-netstat :is(thead, tbody) { display } in @container netstat (max-width: 23rem)',
  'features/home/footer/ui/footer.css: .footer-netstat tbody tr { display } in @container netstat (max-width: 23rem)',
  'features/home/footer/ui/footer.css: .footer-netstat tbody tr { grid-template-columns } in @container netstat (max-width: 23rem)',
  'features/home/footer/ui/footer.css: .footer-netstat tbody td:last-child { grid-column } in @container netstat (max-width: 23rem)',
  'features/home/projects/ui/projects.css: .measured-tiles { grid-template-columns } in @container (min-width: 40rem)',
];

function atRulesAround(node: Node): AtRule[] {
  const found: AtRule[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule') found.push(parent as AtRule);
  }
  return found;
}

function declarations(css: string) {
  const found: { selector: string; property: string; around: AtRule[] }[] = [];
  parse(css).walkDecls((decl) => {
    const rule = decl.parent as Rule;
    if (rule.type !== 'rule') return;
    for (const selector of rule.selectors) {
      found.push({ selector, property: decl.prop, around: atRulesAround(rule) });
    }
  });
  return found;
}

const sameElement = (contained: string, base: string) =>
  contained === base || contained.endsWith(` ${base}`);

function withoutBase(css: string): string[] {
  const all = declarations(css);
  const outside = all.filter((d) => d.around.every((at) => at.name !== 'container'));
  return all.flatMap(({ selector, property, around }) => {
    const query = around.find((at) => at.name === 'container');
    if (!query || !LAYOUT_PROPERTY.test(property)) return [];
    const widens = WIDENS.test(query.params);
    const hasBase = outside.some(
      (base) =>
        sameElement(selector, base.selector) &&
        (!widens ||
          (base.property === property &&
            base.around.some(
              (at) =>
                at.name === 'media' ||
                (at.name === 'supports' && at.params.includes('not (container-type')),
            ))),
    );
    return hasBase ? [] : [`${selector} { ${property} } in @container ${query.params}`];
  });
}

const stylesheets = STYLE_DIRS.flatMap((dir) =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf-8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => `${dir}/${file}`),
);

describe('a layout made with a container query also exists without one', () => {
  it('reports a wide layout that only a container query gives', () => {
    const css =
      '.row { display: grid } @container (min-width: 40rem) { .row { grid-template-columns: 1fr 1fr } }';
    expect(withoutBase(css)).toEqual([
      '.row { grid-template-columns } in @container (min-width: 40rem)',
    ]);
  });

  it('accepts a wide layout that also has a media base', () => {
    const css =
      '@media (min-width: 48rem) { .row { grid-template-columns: 1fr 1fr } } @container (min-width: 40rem) { .row { grid-template-columns: 1fr 1fr } }';
    expect(withoutBase(css)).toEqual([]);
  });

  it('finds only the listed layouts in the stylesheets of the site', () => {
    expect(stylesheets.length).toBeGreaterThan(0);
    const found = stylesheets.flatMap((file) =>
      // behavioral-test-allow: the browsers without container queries cannot run here, so the shipped rules are read
      withoutBase(readFileSync(path.join(ROOT, file), 'utf-8')).map((entry) => `${file}: ${entry}`),
    );
    expect(found).toEqual(NO_FALLBACK_WITHOUT_CONTAINERS);
  });
});
