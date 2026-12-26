import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { readComponentsCss } from '@/__tests__/helpers/components-css';
import { declValue, rulesInMedia, rulesWithSelector } from '@/__tests__/helpers/css-rules';

const stylesheet = parse(readComponentsCss());
const SCRIPTLESS = /scripting:\s*none/;

describe('timezone placeholder rows', () => {
  it('are hidden when the panel failed to load, so unknown times never read as data', () => {
    const [rows] = rulesWithSelector(stylesheet, '.ctz-failed .ctz-sync-row');
    const [spinner] = rulesWithSelector(stylesheet, '.ctz-failed .ctz-sync');

    expect(declValue(rows, 'display')).toBe('none');
    expect(declValue(spinner, 'display')).toBe('none');
  });

  it('are hidden without script, where nothing will ever fill them', () => {
    const [rows] = rulesInMedia(stylesheet, SCRIPTLESS, '.ctz-sync-row');

    expect(declValue(rows, 'display')).toBe('none');
  });
});
