import type { AtRule, Container, Document, Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import {
  compiledSiteStylesheet,
  declValue,
  rulesWithResolvedSelector,
} from '@/__tests__/helpers/css-rules';

const FORCED_COLORS = /forced-colors/;
const LEAD_FACE = '.err-say-lead span';

function isForced(rule: Rule): boolean {
  let node: Container | Document | undefined = rule.parent;
  while (node) {
    if (node.type === 'atrule' && FORCED_COLORS.test((node as AtRule).params)) return true;
    node = node.parent;
  }
  return false;
}

describe('forced colors error lead action', () => {
  it('draws the primary button border around the lead action of the error sentence', async () => {
    const root = await compiledSiteStylesheet();
    const [rule] = rulesWithResolvedSelector(root, LEAD_FACE).filter(isForced);
    expect(declValue(rule, 'border-style')).toBe('double');
    expect(declValue(rule, 'border-width')).toBe('var(--forced-state-width)');
  });
});
