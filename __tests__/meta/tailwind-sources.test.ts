import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwind from '@tailwindcss/postcss';
import postcss from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';
import { TAILWIND_CANARY_CLASS } from '@/tests/support/tailwind-canary';

const ROOT = path.resolve(import.meta.dirname, '../..');
const STYLESHEET = 'app/globals.css';
const SOURCE_DIRECTIVE = /^@source\s+(not\s+)?"([^"]+)";$/gm;
const PUBLISHABLE_PATHSPECS = ['*.ts', '*.tsx', '*.mdx'];
const TEST_ONLY_CLASS = 'mt-[1234rem]';
const USED_CLASS = 'text-signal-400';
const DROPPED_SOURCE = 'features';
const COMPILE_TIMEOUT_MS = 120_000;
const FILE_LISTING_TIMEOUT_MS = 60_000;

const NEVER_PUBLISHED = [
  /(^|\/)__tests__\//,
  /^(scripts|tests|evals|docs|public|patches)\//,
  /^\./,
  /^[^/]+\.config\.[^/]+$/,
  /^(next-env\.d|instrumentation)\.ts$/,
  /\.(test|e2e)\.[^/]+$/,
];

function listedSources(css: string): { included: string[]; excluded: string[] } {
  const included: string[] = [];
  const excluded: string[] = [];
  for (const [, negation, source = ''] of css.matchAll(SOURCE_DIRECTIVE)) {
    const target = negation ? excluded : included;
    target.push(path.posix.join(path.posix.dirname(STYLESHEET), source));
  }
  return { included, excluded };
}

function uncovered(files: readonly string[], included: readonly string[]): string[] {
  return files.filter(
    (file) => !included.some((source) => file === source || file.startsWith(`${source}/`)),
  );
}

function publishedFiles(): string[] {
  return trackedFiles(PUBLISHABLE_PATHSPECS, { cwd: ROOT }).filter(
    (file) => !NEVER_PUBLISHED.some((pattern) => pattern.test(file)),
  );
}

function selectorOf(className: string): string {
  return `.${className.replace(/[[\]]/g, '\\$&')}`;
}

// behavioral-test-allow: the source list is a build input; jsdom compiles no CSS
const stylesheet = readFileSync(path.join(ROOT, STYLESHEET), 'utf8');
const { included } = listedSources(stylesheet);
let compiled = '';

beforeAll(async () => {
  const result = await postcss([tailwind({ base: ROOT, optimize: { minify: false } })]).process(
    stylesheet,
    { from: path.join(ROOT, STYLESHEET) },
  );
  compiled = result.css;
}, COMPILE_TIMEOUT_MS);

describe('tailwind sources', { timeout: FILE_LISTING_TIMEOUT_MS }, () => {
  it('keeps every published file inside a listed source', () => {
    expect(uncovered(publishedFiles(), included)).toEqual([]);
  });

  it('reports files when a source is missing', () => {
    const shortened = included.filter((source) => source !== DROPPED_SOURCE);

    expect(uncovered(publishedFiles(), shortened)).not.toEqual([]);
  });

  it('lists only paths that exist', () => {
    expect(included.filter((source) => !existsSync(path.join(ROOT, source)))).toEqual([]);
  });

  it('ignores class names written in test files', () => {
    expect(compiled).not.toContain(selectorOf(TEST_ONLY_CLASS));
  });

  it('ignores class names written outside the sources', () => {
    expect(compiled).not.toContain(selectorOf(TAILWIND_CANARY_CLASS));
  });

  it('still emits a class the site uses', () => {
    expect(compiled).toContain(selectorOf(USED_CLASS));
  });
});
