import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { aiMajor, renderProjection } from '../ci/detect-changes.ts';

const PKG = JSON.stringify({ dependencies: { ai: '^6.0.0' } });
const KNOWN_KEYS = ['overrides', 'patchedDependencies', 'allowBuilds'];
const REAL_FILE = readFileSync(join(import.meta.dirname, '../../pnpm-workspace.yaml'), 'utf8');
const GENERATED_RUNS = 300;
const BYTE_ORDER_MARK = '\uFEFF';

interface Projection {
  settings: string[][];
}

function linesRead(text: string): string[][] {
  return (JSON.parse(renderProjection(PKG, text)) as Projection).settings;
}

function asText(mapping: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries((mapping ?? {}) as Record<string, unknown>).map(([name, value]) => [
      name,
      String(value),
    ]),
  );
}

function expectSameAsTheParser(text: string): void {
  const parsed = (parse(text) ?? {}) as Record<string, unknown>;
  linesRead(text).forEach((lines, index) => {
    const key = KNOWN_KEYS[index] ?? '';
    const reread = (parse(lines.join('\n')) ?? {}) as Record<string, unknown>;
    expect(asText(reread[key]), key).toEqual(asText(parsed[key]));
  });
}

const OTHER_FORMS: Record<string, string> = {
  'a double quoted key': '"overrides":\n  ai: ^7.0.0\n',
  'a single quoted key': "'overrides':\n  ai: ^7.0.0\n",
  'a space before the colon': 'overrides :\n  ai: ^7.0.0\n',
  'an escaped key': '"over\\x72ides":\n  ai: ^7.0.0\n',
  'an alias as the value': 'base: &base\n  ai: ^7.0.0\noverrides: *base\n',
  'a merge of an alias': 'base: &base\n  overrides:\n    ai: ^7.0.0\n<<: *base\n',
  'an alias inside the block': 'base: &v ^7.0.0\noverrides:\n  ai: *v\n',
  'an indented document': '  overrides:\n    ai: ^7.0.0\n',
  'a byte order mark': `${BYTE_ORDER_MARK}overrides:\n  ai: ^7.0.0\n`,
  'a flow mapping as the value': 'overrides: { ai: ^7.0.0 }\n',
  'a flow mapping as the document': '{ overrides: { ai: ^7.0.0 } }\n',
  'an explicit key': '? overrides\n: ai: ^7.0.0\n',
  'a tagged key': '!!str overrides:\n  ai: ^7.0.0\n',
  'a value on the next line': 'overrides:\n  ai:\n    ^7.0.0\n',
};

describe('the pnpm settings reader that runs without a YAML parser', () => {
  it.each(Object.entries(OTHER_FORMS))('throws on %s, and never reads nothing', (_form, text) => {
    expect(() => renderProjection(PKG, text)).toThrow('pnpm-workspace.yaml line');
    expect(() => aiMajor(PKG, text)).toThrow('pnpm-workspace.yaml line');
  });

  it('throws, or reads what a parser reads, on generated files in other forms', () => {
    const key = fc.constantFrom(
      ...KNOWN_KEYS.flatMap((name) => [name, `"${name}"`, `'${name}'`, `${name} `, `&a ${name}`]),
    );
    const lead = fc.constantFrom('', BYTE_ORDER_MARK, '  ', '---\n', '# note\n');
    const value = fc.constantFrom('^7.0.0', "'^7.0.0'", '&v ^7.0.0', '!!str ^7.0.0');
    const file = fc
      .tuple(lead, key, fc.constantFrom('', ' ', ' # note'), value)
      .map(
        ([start, name, tail, range]) =>
          `${start}${name}:${tail}\n${start.trim() === '' ? start : ''}  ai: ${range}\n`,
      )
      .filter((text) => {
        try {
          parse(text);
          return true;
        } catch {
          return false;
        }
      });

    fc.assert(
      fc.property(file, (text) => {
        try {
          linesRead(text);
        } catch (error) {
          expect(String(error)).toContain('pnpm-workspace.yaml line');
          return;
        }
        expectSameAsTheParser(text);
      }),
      { numRuns: GENERATED_RUNS },
    );
  });

  it('reads the committed file as a YAML parser reads it', () => {
    expect(
      Object.keys(asText((parse(REAL_FILE) as Record<string, unknown>).overrides)),
    ).not.toEqual([]);
    expectSameAsTheParser(REAL_FILE);
  });

  it('reads generated files as a YAML parser reads them', () => {
    const word = fc.stringMatching(/^[a-z][a-z0-9-]{0,6}$/);
    const name = fc.oneof(
      word,
      word.map((part) => `'@scope/${part}'`),
      word.map((part) => `"${part}@1>${part}"`),
      fc.constant('ai'),
      fc.constant("'ai'"),
    );
    const version = fc
      .tuple(fc.nat(9), fc.nat(99))
      .map(([major, minor]) => `^${major}.${minor}.0`)
      .chain((range) => fc.constantFrom(range, `'${range}'`, `"${range}"`, `${range} # pinned`));
    const block = fc.uniqueArray(fc.tuple(name, version), {
      selector: ([key]) => key.replace(/['"]/g, ''),
      maxLength: 4,
    });
    const noise = fc.constantFrom('', '\n', '# a note\n', 'minimumReleaseAge: 1\n', 'list:\n- a\n');
    const file = fc
      .tuple(
        fc.subarray(KNOWN_KEYS),
        fc.tuple(block, block, block),
        noise,
        fc.constantFrom('  ', '    '),
        fc.constantFrom('\n', '\r\n'),
      )
      .map(([keys, blocks, between, indent, eol]) =>
        keys
          .map((key, index) => {
            const entries = blocks[index] ?? [];
            const body = entries.map(([entry, value]) => `${indent}${entry}: ${value}\n`).join('');
            const lead = index === 0 ? between : '\n# next\n';
            return `${lead}${key}:${body === '' ? ' {}' : ''}\n${body}`;
          })
          .join('')
          .replaceAll('\n', eol),
      );

    fc.assert(
      fc.property(file, (text) => {
        expectSameAsTheParser(text);
        const spec = asText((parse(text) as Record<string, unknown> | null)?.overrides).ai;
        const major = spec === undefined ? 6 : Number.parseInt(spec.slice(1), 10);
        expect(aiMajor(PKG, text)).toBe(major);
      }),
      { numRuns: GENERATED_RUNS },
    );
  });
});
