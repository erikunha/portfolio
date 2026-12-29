import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isMain } from '../lib/is-main.ts';
import { checkDocPaths } from './check-doc-paths.ts';
import { checkDocScripts } from './check-doc-scripts.ts';

const START_MARKER = '<!-- doc-drift:start -->';
const END_MARKER = '<!-- doc-drift:end -->';
const DEFAULT_DOC_PATH = 'ARCHITECTURE.md';
const DOC_ARG_INDEX = 2;
const SUCCESS_EXIT_CODE = 0;
const FAILURE_EXIT_CODE = 1;
const ALL_GATES_FLAG = '--all';
const NOT_FOUND = -1;

function extractPaths(text: string): string[] {
  const paths: string[] = [];
  for (const raw of text.split('\n')) {
    if (/^\s*```/.test(raw)) continue;
    const noComment = raw.replace(/#.*$/, '');
    const trimmed = noComment.trim();
    if (trimmed === '') continue;
    const token = (trimmed.split(/\s+/)[0] ?? '').replace(/[,/]+$/, '');
    if (token === '') continue;
    paths.push(token);
  }
  return paths;
}

function checkDocDrift(docArgument: string | undefined): number {
  const docPath = resolve(docArgument ?? DEFAULT_DOC_PATH);
  const baseDir = dirname(docPath);

  let source: string;
  try {
    source = readFileSync(docPath, 'utf8');
  } catch {
    console.error(`✗ doc-drift: cannot read ${docPath}`);
    return FAILURE_EXIT_CODE;
  }

  const startIdx = source.indexOf(START_MARKER);
  const endIdx = source.indexOf(END_MARKER);
  if (startIdx === NOT_FOUND || endIdx === NOT_FOUND || endIdx < startIdx) {
    console.error(
      `✗ doc-drift: missing or malformed marker in ${docPath}.\n` +
        '  Expected the directory tree to be wrapped in:\n' +
        `    ${START_MARKER}\n    \`\`\`\n    …tree…\n    \`\`\`\n    ${END_MARKER}\n` +
        '  Refusing to pass a gate whose input cannot be located.',
    );
    return FAILURE_EXIT_CODE;
  }

  const region = source.slice(startIdx + START_MARKER.length, endIdx);
  const referenced = extractPaths(region);
  const stale = referenced.filter((path) => !existsSync(join(baseDir, path)));

  if (stale.length === 0) {
    console.log(`✓ doc-drift: ${referenced.length} paths checked, 0 stale`);
    return SUCCESS_EXIT_CODE;
  }

  console.error(
    `✗ doc-drift: ${stale.length} stale path(s) in ${docPath} (referenced, not on disk):`,
  );
  for (const path of stale) console.error(`  ${path}`);
  console.error('  Fix the tree to match the repo, or restore the path. Drift is a CI failure.');
  return FAILURE_EXIT_CODE;
}

function checkAllDocGates(): number {
  const gates = [
    () => checkDocDrift(undefined),
    () => checkDocScripts(undefined),
    () => checkDocPaths(undefined),
  ];
  const passed = gates.every((gate) => gate() === SUCCESS_EXIT_CODE);
  return passed ? SUCCESS_EXIT_CODE : FAILURE_EXIT_CODE;
}

if (isMain(import.meta.url)) {
  const argument = process.argv[DOC_ARG_INDEX];
  process.exit(argument === ALL_GATES_FLAG ? checkAllDocGates() : checkDocDrift(argument));
}
