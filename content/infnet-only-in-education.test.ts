import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const SOURCE_DIRECTORIES = ['content', 'features', 'lib'];
const DOCS_DIRECTORY = 'docs';
const HISTORY_DIRECTORY = 'docs/decisions/';
const ALLOWED_SOURCE = 'content/education.ts';
const SOURCE_FILE = /\.(?:ts|tsx)$/;
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx)$/;
const ROOT_README = 'README.md';
const MARKDOWN_FILE = /\.md$/;
const COURSE_MENTION = /infnet|\bMBA\b/i;

const filesUnder = (directory: string, accepts: (name: string) => boolean): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(path, accepts);
    return accepts(entry.name) ? [path] : [];
  });

const mentionsCourse = (path: string): boolean => COURSE_MENTION.test(readFileSync(path, 'utf8'));

describe('the MBA course appears only in the education section', () => {
  it('names Infnet or the MBA in no content or lib source except education.ts', () => {
    const offenders = SOURCE_DIRECTORIES.flatMap((name) =>
      filesUnder(join(ROOT, name), (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file)),
    )
      .map((path) => relative(ROOT, path))
      .filter((path) => path !== ALLOWED_SOURCE)
      .filter((path) => mentionsCourse(join(ROOT, path)));
    expect(
      offenders,
      'the course is published in the education section only: every other surface, the ask facts and the eval corpus included, must not name it',
    ).toEqual([]);
  });

  it('names Infnet or the MBA in no doc under docs/ and not in the root README', () => {
    const docs = filesUnder(join(ROOT, DOCS_DIRECTORY), (file) => MARKDOWN_FILE.test(file));
    const offenders = [...docs, join(ROOT, ROOT_README)]
      .map((path) => relative(ROOT, path))
      .filter((path) => !path.startsWith(HISTORY_DIRECTORY))
      .filter((path) => mentionsCourse(join(ROOT, path)));
    expect(offenders).toEqual([]);
  });

  it('still names the course in education.ts, so the guard reads the right file', () => {
    expect(mentionsCourse(join(ROOT, ALLOWED_SOURCE))).toBe(true);
  });
});
