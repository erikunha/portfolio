import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const STYLE_DIRS = ['app', 'components', 'design-system', 'features'];
const BOX_LENGTH = /^--(?!.*(?:line-height|caret-height)$).*-(?:height|size|inset|clearance|room)$/;
const ANY_PROPERTY = /^--/;
const BARS_FILE = 'app/css/base.css';
const OWN_FONT_UNIT = /[\d.](?:em|ch|ex)\b/;

function lengthsInOwnFont(css: string, properties = BOX_LENGTH): string[] {
  const found: string[] = [];
  parse(css).walkDecls(properties, (decl) => {
    if (OWN_FONT_UNIT.test(decl.value)) found.push(`${decl.prop}: ${decl.value.trim()}`);
  });
  return found;
}

const stylesheets = STYLE_DIRS.flatMap((dir) =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf-8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => `${dir}/${file}`),
);

describe('a shared box length is the same on every element that reads it', () => {
  it('reports a length that follows the font of the element that reads it', () => {
    expect(lengthsInOwnFont(':root { --bar-height: 4.5em; --root-size: 1em }')).toEqual([
      '--bar-height: 4.5em',
      '--root-size: 1em',
    ]);
  });

  it('accepts rem, and em in a line height', () => {
    expect(lengthsInOwnFont(':root { --bar-height: 4.5rem; --text-line-height: 1em }')).toEqual([]);
  });

  it('keeps every shared length of the bars in rem, whatever its name', () => {
    expect(
      lengthsInOwnFont(readFileSync(path.join(ROOT, BARS_FILE), 'utf-8'), ANY_PROPERTY),
    ).toEqual([]);
    expect(lengthsInOwnFont(':root { --dock-chrome: calc(1px + 2.75em) }', ANY_PROPERTY)).toEqual([
      '--dock-chrome: calc(1px + 2.75em)',
    ]);
  });

  it.each(stylesheets)('%s keeps its box lengths in rem', (file) => {
    expect(
      lengthsInOwnFont(readFileSync(path.join(ROOT, file), 'utf-8')),
      'a custom property is inherited as text where @property is unknown, so em means a different size on each element; use rem',
    ).toEqual([]);
  });
});
