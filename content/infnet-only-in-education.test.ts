import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const SCANNED_DIRECTORIES = ['content', 'lib'];
const ALLOWED_SOURCE = 'content/education.ts';
const SOURCE_FILE = /\.(?:ts|tsx)$/;
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx)$/;
const COURSE_MENTION = /infnet|\bMBA\b/i;

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [path] : [];
  });

describe('the MBA course appears only in the education section', () => {
  it('names Infnet or the MBA in no content or lib source except education.ts', () => {
    const offenders = SCANNED_DIRECTORIES.flatMap((name) => sourceFiles(join(ROOT, name)))
      .map((path) => relative(ROOT, path))
      .filter((path) => path !== ALLOWED_SOURCE)
      .filter((path) => COURSE_MENTION.test(readFileSync(join(ROOT, path), 'utf8')));
    expect(
      offenders,
      'the course is published in the education section only: every other surface, the ask facts and the eval corpus included, must not name it',
    ).toEqual([]);
  });

  it('still names the course in education.ts, so the guard reads the right file', () => {
    expect(readFileSync(join(ROOT, ALLOWED_SOURCE), 'utf8')).toMatch(COURSE_MENTION);
  });
});
