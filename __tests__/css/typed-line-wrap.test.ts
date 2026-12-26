import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { readStylesheets } from '@/__tests__/helpers/stylesheets';

const TYPED_LINE = /\[data-type-reveal\]/;
const WRAP_PROPERTIES = ['white-space', 'text-wrap', 'text-wrap-mode'];
const UNWRAPPABLE = ['nowrap', 'pre'];

function typedLineRules() {
  return readStylesheets().flatMap(({ file, source }) => {
    const rules: Array<{ rule: string; wrapping: string[] }> = [];
    parse(source).walkRules(TYPED_LINE, (rule) => {
      const wrapping: string[] = [];
      rule.walkDecls((decl) => {
        if (WRAP_PROPERTIES.includes(decl.prop)) wrapping.push(decl.value);
      });
      rules.push({ rule: `${file}: ${rule.selector}`, wrapping });
    });
    return rules;
  });
}

describe('typed lines', () => {
  const rules = typedLineRules();

  it('finds the rules that style a typed line', () => {
    expect(rules).not.toEqual([]);
  });

  it('can all wrap, so a line wider than its screen never scrolls the page sideways', () => {
    const unwrappable = rules.filter(({ wrapping }) =>
      wrapping.some((value) => UNWRAPPABLE.includes(value)),
    );
    expect(unwrappable.map(({ rule }) => rule)).toEqual([]);
  });
});
