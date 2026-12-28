import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type Declaration, type Node, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import { componentsCssFiles, resolveViewportTokens } from '@/__tests__/helpers/components-css';

const MODULES_PARTIAL = 'components/Module/Module.css';
const MODULES_PATH = path.resolve(process.cwd(), MODULES_PARTIAL);
const ESTIMATE_PROPERTY = '--module-estimate';
const BASE_SELECTOR = '.module-deferred';
const REM_PX = 16;
const LAST_WIDTH_PX = 1920;
const COARSE_CEILING_REM = 48;
const SUBPIXEL_BELOW_PX = 0.02;
const MEDIA_FEATURE = /^\(\s*([\w-]+)\s*:\s*([^)]+?)\s*\)$/;
const LENGTH = /^([\d.]+)(rem|px)$/;
const AND_JOIN = /\s+and\s+/;

type Step = readonly [fromRem: number, estimateRem: number];

type Band = {
  base: number;
  steps: readonly Step[];
};

type Ladder = Band & { coarse?: Band };

const LADDERS: Record<string, Ladder> = {
  'sec-git-log': {
    base: 200,
    steps: [
      [21.25, 193.125],
      [21.875, 189.375],
      [22.5, 178.75],
      [23.75, 171.25],
      [26.25, 155.625],
      [30.625, 139.375],
      [35, 128.125],
      [37.5, 123.125],
      [45.625, 109.375],
    ],
  },
  'sec-hottest-takes': {
    base: 238.75,
    steps: [
      [21.25, 226.25],
      [23.125, 196.875],
      [25.625, 175],
      [28.75, 162.5],
      [32.5, 143.75],
      [36.25, 132.5],
      [40.625, 121.25],
      [45.625, 106.25],
      [48, 135.625],
      [50.625, 123.125],
      [56.875, 111.875],
      [65.625, 96.875],
    ],
  },
  'sec-guitar': {
    base: 192,
    coarse: {
      base: 223,
      steps: [
        [21.25, 207.25],
        [43.75, 215.5],
      ],
    },
    steps: [
      [21.25, 181],
      [43.75, 193],
      [48, 97.5],
      [50.625, 85.5],
      [80, 74.5],
    ],
  },
  'sec-contact': {
    base: 170.625,
    steps: [
      [22.5, 164.375],
      [30, 151.25],
      [48, 131.875],
      [64, 66.875],
    ],
  },
};

const DEFERRED_BASE_REM = 32.5;

type Environment = { widthPx: number; coarse: boolean };
type Entry = { selector: string; conditions: string[]; rem: number };

function toRem(value: string): number {
  const match = value.trim().match(LENGTH);
  if (!match) throw new Error(`"${value}" is not a rem or px length`);
  const amount = Number.parseFloat(match[1] ?? '');
  return match[2] === 'rem' ? amount : amount / REM_PX;
}

function ownerRule(node: Declaration): Rule {
  let parent: Node['parent'] = node.parent;
  while (parent && parent.type !== 'rule') parent = parent.parent;
  if (!parent) throw new Error(`${ESTIMATE_PROPERTY} sits outside a rule`);
  return parent as Rule;
}

function conditionsOf(node: Declaration): string[] {
  const conditions: string[] = [];
  let parent: Node['parent'] = node.parent;
  while (parent) {
    if (parent.type === 'atrule') {
      const rule = parent as AtRule;
      if (rule.name === 'media') conditions.unshift(rule.params);
      else if (rule.name !== 'layer') throw new Error(`@${rule.name} is not understood here`);
    }
    parent = parent.parent;
  }
  return conditions;
}

function readEntries(): Entry[] {
  // behavioral-test-allow: reads the shipped stylesheet partial; jsdom cannot evaluate media-query resolution
  const source = resolveViewportTokens(readFileSync(MODULES_PATH, 'utf-8'));
  const entries: Entry[] = [];
  postcss.parse(source).walkDecls(ESTIMATE_PROPERTY, (decl) => {
    entries.push({
      selector: ownerRule(decl).selector,
      conditions: conditionsOf(decl),
      rem: toRem(decl.value),
    });
  });
  return entries;
}

function matches(condition: string, environment: Environment): boolean {
  return condition.split(AND_JOIN).every((part) => {
    const match = part.trim().match(MEDIA_FEATURE);
    if (!match) throw new Error(`media condition "${part}" is not understood here`);
    const [, feature, value] = match;
    if (feature === 'min-width') return environment.widthPx >= toRem(value ?? '') * REM_PX;
    if (feature === 'pointer' && value === 'coarse') return environment.coarse;
    throw new Error(`media feature "${feature}: ${value}" is not understood here`);
  });
}

function resolvedRem(entries: Entry[], id: string, environment: Environment): number {
  const applies = (selector: string) =>
    entries.filter(
      (entry) =>
        entry.selector === selector &&
        entry.conditions.every((condition) => matches(condition, environment)),
    );
  const own = applies(`#${id}`).at(-1) ?? applies(BASE_SELECTOR).at(-1);
  if (!own) throw new Error(`#${id} resolves no estimate`);
  return own.rem;
}

function expectedRem(ladder: Ladder, environment: Environment): number {
  const touchBand = environment.coarse && environment.widthPx < COARSE_CEILING_REM * REM_PX;
  const band = touchBand && ladder.coarse ? ladder.coarse : ladder;
  const reached = band.steps.filter(([from]) => environment.widthPx >= from * REM_PX);
  return reached.at(-1)?.[1] ?? band.base;
}

describe('deferred module estimate ladders', () => {
  const entries = readEntries();

  it('ships Module.css through globals.css', () => {
    expect(componentsCssFiles()).toContain(MODULES_PARTIAL);
  });

  it('keeps the generic placeholder estimate on .module-deferred', () => {
    const base = entries.filter((entry) => entry.selector === BASE_SELECTOR);
    expect(base.map((entry) => [entry.conditions, entry.rem])).toEqual([[[], DEFERRED_BASE_REM]]);
  });

  it('owns only the four measured sections', () => {
    const ids = new Set(
      entries.map((entry) => entry.selector).filter((selector) => selector !== BASE_SELECTOR),
    );
    expect(ids).toEqual(new Set(Object.keys(LADDERS).map((id) => `#${id}`)));
  });

  for (const [id, ladder] of Object.entries(LADDERS)) {
    for (const coarse of [false, true]) {
      it(`#${id} resolves its measured estimate at every width, ${coarse ? 'coarse' : 'fine'} pointer`, () => {
        const mismatches: string[] = [];
        for (let widthPx = 0; widthPx <= LAST_WIDTH_PX; widthPx += 1) {
          const environment = { widthPx, coarse };
          const actual = resolvedRem(entries, id, environment);
          const expected = expectedRem(ladder, environment);
          if (actual !== expected)
            mismatches.push(`${widthPx}px: ${actual}rem, want ${expected}rem`);
        }
        expect(mismatches).toEqual([]);
      });
    }

    it(`#${id} changes estimate exactly at each band edge`, () => {
      for (const [coarse, band] of [
        [false, ladder],
        [true, ladder.coarse],
      ] as const) {
        for (const [from, estimate] of band?.steps ?? []) {
          const edgePx = from * REM_PX;
          const at = resolvedRem(entries, id, { widthPx: edgePx, coarse });
          const below = resolvedRem(entries, id, { widthPx: edgePx - SUBPIXEL_BELOW_PX, coarse });
          expect(at).toBe(estimate);
          expect(below).not.toBe(estimate);
        }
      }
    });
  }
});
