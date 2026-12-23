#!/usr/bin/env tsx
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from '../lib/is-main';
import { readSnapshot } from './artifact';
import { captureBaseline, DEFAULT_CAPTURE_DIR } from './capture';
import { diffSnapshots, formatDiff, isEmptyDiff } from './diff';

export interface CompareResult {
  code: number;
  output: string;
}

export interface CompareOptions {
  ignore?: readonly string[];
}

const IDENTICAL_EXIT = 0;
const DIFFERENT_EXIT = 1;
const UNREADABLE_EXIT = 2;
const META_FILE = 'meta.json';
const BASE_DIR = join(DEFAULT_CAPTURE_DIR, 'base');
const HEAD_DIR = join(DEFAULT_CAPTURE_DIR, 'head');
const LINE_BREAK = '\n';

function load(dir: string): { snapshot: Record<string, string> } | { problem: string } {
  try {
    const snapshot = readSnapshot(dir);
    const content = Object.keys(snapshot).filter((path) => path !== META_FILE);
    return content.length === 0 ? { problem: `${dir} holds no captured files` } : { snapshot };
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
}

export function compareDirectories(
  baseDir: string,
  headDir: string,
  options: CompareOptions = {},
): CompareResult {
  const base = load(baseDir);
  const head = load(headDir);
  const problems = [base, head].flatMap((side) => ('problem' in side ? [side.problem] : []));
  if ('problem' in base || 'problem' in head) {
    return { code: UNREADABLE_EXIT, output: `${problems.join(LINE_BREAK)}${LINE_BREAK}` };
  }
  const diff = diffSnapshots(base.snapshot, head.snapshot, {
    ignore: [META_FILE, ...(options.ignore ?? [])],
  });
  if (isEmptyDiff(diff)) return { code: IDENTICAL_EXIT, output: '' };
  return { code: DIFFERENT_EXIT, output: formatDiff(diff) };
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      base: { type: 'string', default: BASE_DIR },
      head: { type: 'string' },
      ignore: { type: 'string', multiple: true, default: [] },
    },
  });
  let headDir = values.head;
  if (headDir === undefined) {
    headDir = HEAD_DIR;
    await captureBaseline({ root: process.cwd(), out: headDir });
  }
  const result = compareDirectories(values.base, headDir, { ignore: values.ignore });
  if (result.code === IDENTICAL_EXIT) {
    process.stdout.write(`baseline:compare ${values.base} and ${headDir} are identical\n`);
  } else {
    process.stderr.write(result.output);
  }
  return result.code;
}

if (isMain(import.meta.url)) {
  process.exitCode = await main();
}
