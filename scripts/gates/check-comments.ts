import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type TypeScript from '@typescript/typescript6';
import { isMain } from '../lib/is-main.ts';

const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const GIT_BUFFER_MIB = 64;
const GIT_BUFFER = GIT_BUFFER_MIB * BYTES_PER_MIB;

const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;

export interface ProseComment {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

const DIRECTIVE =
  /^(?:\/\/\/?|\/\*\*?)\s*(?:biome-ignore|behavioral-test-allow|turbopackIgnore: true|@ts-[a-z-]+|<reference\b|#!)/;
const SHEBANG = /^#!/;
const JSX_FILE = /\.[cm]?[jt]sx$/;
const COMMENT_OPENER = /\/(?=[/*])/g;
const TRIVIA_ONLY = /^[\s\u0085\u200b]*$/;

const scriptKind = (file: string): TypeScript.ScriptKind =>
  JSX_FILE.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;

function commentProbe(text: string): ((node: TypeScript.Node) => boolean) | undefined {
  const openers = Array.from(text.matchAll(COMMENT_OPENER), (match) => match.index);
  if (openers.length === 0) return undefined;
  return (node) => {
    const next = openers.find((opener) => opener >= node.pos);
    if (next === undefined) return false;
    return next < node.end || TRIVIA_ONLY.test(text.slice(node.end, next));
  };
}

export function proseComments(file: string, text: string): ProseComment[] {
  const mayHoldComment = commentProbe(text);
  if (mayHoldComment === undefined) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const seen = new Set<number>();
  const found: ProseComment[] = [];
  const collect = (ranges: readonly TypeScript.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      const comment = text.slice(range.pos, range.end);
      if (DIRECTIVE.test(comment) || SHEBANG.test(comment)) continue;
      const { line } = source.getLineAndCharacterOfPosition(range.pos);
      found.push({ file, line: line + 1, text: comment.split('\n')[0] ?? '' });
    }
  };
  const visit = (node: TypeScript.Node): void => {
    collect(ts.getLeadingCommentRanges(text, node.pos));
    collect(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(source)) if (mayHoldComment(child)) visit(child);
  };
  visit(source);
  return found;
}

export const readProseComments = (root: string, file: string): ProseComment[] =>
  proseComments(file, readFileSync(join(root, file), 'utf8'));

const SCRIPT_SOURCE = /\.[cm]?[jt]sx?$/;
const TEST_SOURCE = /(?:^|\/)(?:__tests__|tests)\/|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;
const GENERATED: ReadonlySet<string> = new Set(['next-env.d.ts']);

export const isTestSource = (file: string): boolean => TEST_SOURCE.test(file);

export function scannedSources(tracked: readonly string[]): { source: string[]; tests: string[] } {
  const scripts = tracked.filter((file) => SCRIPT_SOURCE.test(file) && !GENERATED.has(file));
  return {
    source: scripts.filter((file) => !isTestSource(file)),
    tests: scripts.filter(isTestSource),
  };
}

const EXIT = { OK: 0, FAILED: 1 } as const;

function trackedFiles(root: string): string[] {
  return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: GIT_BUFFER })
    .split('\n')
    .filter((file) => file !== '');
}

export function countTestComments(root: string): number {
  return scannedSources(trackedFiles(root)).tests.reduce(
    (sum, file) => sum + readProseComments(root, file).length,
    0,
  );
}

export function checkComments(root: string, write: (line: string) => void): number {
  const { source } = scannedSources(trackedFiles(root));
  const found = source.flatMap((file) => readProseComments(root, file));
  for (const comment of found) write(`${comment.file}:${comment.line} ${comment.text}`);
  write(`comments: ${source.length} source files scanned, ${found.length} prose comments`);
  return found.length === 0 ? EXIT.OK : EXIT.FAILED;
}

if (isMain(import.meta.url)) {
  process.exit(checkComments(process.cwd(), (line) => process.stdout.write(`${line}\n`)));
}
