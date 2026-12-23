import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSnapshot, writeSnapshot } from '../baseline/artifact';
import { compareDirectories } from '../baseline/compare';
import { HTML_ROUTES, routeSlug } from '../baseline/targets';

const scratch = (): string => mkdtempSync(join(tmpdir(), 'baseline-artifact-'));

describe('writeSnapshot and readSnapshot', () => {
  it('writes nested files and reads the same snapshot back', () => {
    const dir = join(scratch(), 'out');
    const snapshot = { 'a.txt': 'one\n', 'html/b.html': '<p>x</p>\n', 'deep/er/c.txt': 'c' };
    writeSnapshot(dir, snapshot);
    expect(readFileSync(join(dir, 'html/b.html'), 'utf8')).toBe('<p>x</p>\n');
    expect(readSnapshot(dir)).toEqual(snapshot);
  });

  it('replaces what an earlier capture left in the directory', () => {
    const dir = join(scratch(), 'out');
    writeSnapshot(dir, { 'old.txt': '1', 'keep.txt': '2' });
    writeSnapshot(dir, { 'keep.txt': '3' });
    expect(existsSync(join(dir, 'old.txt'))).toBe(false);
    expect(readSnapshot(dir)).toEqual({ 'keep.txt': '3' });
  });

  it('refuses a path that would leave the directory', () => {
    const dir = join(scratch(), 'out');
    expect(() => writeSnapshot(dir, { '../escape.txt': 'x' })).toThrow(/outside/);
    expect(() => writeSnapshot(dir, { '/abs.txt': 'x' })).toThrow(/outside/);
  });

  it('refuses to overwrite a directory it did not create', () => {
    const dir = scratch();
    writeFileSync(join(dir, 'precious.txt'), 'keep me');
    expect(() => writeSnapshot(dir, { 'a.txt': '1' })).toThrow(/not a baseline capture/);
    expect(readFileSync(join(dir, 'precious.txt'), 'utf8')).toBe('keep me');
  });

  it('refuses to read a directory that does not exist', () => {
    expect(() => readSnapshot(join(scratch(), 'missing'))).toThrow(/does not exist/);
  });
});

describe('compareDirectories', () => {
  const capture = (snapshot: Record<string, string>): string => {
    const dir = join(scratch(), 'cap');
    writeSnapshot(dir, snapshot);
    return dir;
  };

  it('is empty and exits 0 when a capture is compared with itself', () => {
    const dir = capture({ 'routes/table.txt': '/\tpage\n', 'meta.json': '{"commit":"a"}' });
    expect(compareDirectories(dir, dir)).toEqual({ code: 0, output: '' });
  });

  it('exits 0 for two equal captures that differ only in meta.json', () => {
    const base = capture({ 'a.txt': '1', 'meta.json': '{"commit":"a"}' });
    const head = capture({ 'a.txt': '1', 'meta.json': '{"commit":"b"}' });
    expect(compareDirectories(base, head).code).toBe(0);
  });

  it('exits 1 with a readable diff when a file changed', () => {
    const base = capture({ 'js/first-load.txt': '/\t100\n/cv\t90\n' });
    const head = capture({ 'js/first-load.txt': '/\t100\n/cv\t95\n' });
    const result = compareDirectories(base, head);
    expect(result.code).toBe(1);
    expect(result.output).toContain('changed: js/first-load.txt');
    expect(result.output).toContain('- /cv\t90');
    expect(result.output).toContain('+ /cv\t95');
  });

  it('exits 1 for an added and a removed file', () => {
    const base = capture({ 'gone.txt': '1' });
    const head = capture({ 'new.txt': '1' });
    const result = compareDirectories(base, head);
    expect(result.code).toBe(1);
    expect(result.output).toContain('removed: gone.txt');
    expect(result.output).toContain('added: new.txt');
  });

  it('skips the paths it is told to ignore', () => {
    const base = capture({ 'html/a.html': '1', 'js/x.txt': '1' });
    const head = capture({ 'html/a.html': '2', 'js/x.txt': '1' });
    expect(compareDirectories(base, head, { ignore: ['html'] }).code).toBe(0);
  });

  it('exits 2 and says which side is missing, so an absent baseline never reads as equal', () => {
    const present = capture({ 'a.txt': '1' });
    const missing = join(scratch(), 'nope');
    const result = compareDirectories(missing, present);
    expect(result.code).toBe(2);
    expect(result.output).toContain(missing);
  });

  it('exits 2 when a capture holds no files, so an empty capture never reads as equal', () => {
    const empty = join(scratch(), 'empty');
    mkdirSync(empty);
    const present = capture({ 'a.txt': '1' });
    expect(compareDirectories(empty, present).code).toBe(2);
  });
});

describe('routeSlug', () => {
  it('names the root route and nested routes with a flat file name', () => {
    expect(routeSlug('/')).toBe('root');
    expect(routeSlug('/pt')).toBe('pt');
    expect(routeSlug('/design-system/primitives/button')).toBe('design-system--primitives--button');
    expect(routeSlug('/api/erik.json')).toBe('api--erik.json');
  });

  it('gives every captured html route a distinct slug', () => {
    const slugs = HTML_ROUTES.map(routeSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('covers the routes section 4 item 2 lists, with an unknown path in each locale', () => {
    const wanted = [
      '/',
      '/pt',
      '/cv',
      '/pt/cv',
      '/summary',
      '/pt/summary',
      '/privacy',
      '/pt/privacy',
      '/links',
      '/links/en',
      '/design-system',
      '/design-system/components',
      '/design-system/tokens',
    ];
    for (const route of wanted) expect(HTML_ROUTES).toContain(route);
    expect(HTML_ROUTES.some((route) => route.startsWith('/design-system/primitives/'))).toBe(true);
    expect(HTML_ROUTES.some((route) => /^\/[^/]*unknown/.test(route))).toBe(true);
    expect(HTML_ROUTES.some((route) => /^\/pt\/[^/]*unknown/.test(route))).toBe(true);
  });
});
