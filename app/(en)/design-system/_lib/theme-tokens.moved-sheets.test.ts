import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import postcss, { type Declaration } from 'postcss';
import { describe, expect, it } from 'vitest';
import { getThemeTokens } from './theme-tokens';

const THEME_SHEET = 'app/css/theme.css';

function trackedSheets(): string[] {
  const listed = execFileSync('git', ['ls-files', '-z', '--full-name', '--', ':/*.css'], {
    encoding: 'utf8',
  });
  const others = listed.split('\0').filter((file) => file !== '' && file !== THEME_SHEET);
  return [THEME_SHEET, ...others.sort()];
}

function themeProperties(file: string): [string, string][] {
  const found: [string, string][] = [];
  postcss.parse(readFileSync(file, 'utf8')).walkAtRules('theme', (block) => {
    const declarations = block.nodes?.filter((node): node is Declaration => node.type === 'decl');
    for (const { prop, value } of declarations ?? []) {
      if (prop.startsWith('--')) found.push([prop, value.replace(/\s+/g, ' ').trim()]);
    }
  });
  return found;
}

describe('getThemeTokens across feature stylesheets', () => {
  it('lists every @theme property of every tracked sheet, theme.css first and then by path', () => {
    const listed = getThemeTokens()
      .filter((token) => token.scope === 'theme')
      .map((token) => [token.name, token.value]);
    expect(listed).toEqual(trackedSheets().flatMap(themeProperties));
  });
});
