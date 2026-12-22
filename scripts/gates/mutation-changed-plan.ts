import { appendFileSync } from 'node:fs';
import { isMain } from '../lib/is-main.ts';
import {
  announce,
  EXIT_INFRA,
  EXIT_OK,
  readBase,
  type Selection,
  selectFromDiff,
} from './check-mutation-changed.ts';

interface PlanOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
  outputPath?: string | undefined;
}

const ARGV_OFFSET = 2;

export function main(
  argv: string[],
  {
    log = console.log,
    err = console.error,
    outputPath = process.env.GITHUB_OUTPUT,
  }: PlanOptions = {},
): number {
  const base = readBase(argv);
  let selection: Selection;
  try {
    selection = selectFromDiff(base);
  } catch (error) {
    err(
      `[mutation-changed-plan] INFRA: cannot list the changed files: ${(error as Error).message}`,
    );
    return EXIT_INFRA;
  }
  if (selection.files.length === 0) {
    log(
      `[mutation-changed-plan] OK: No changed file is covered by the Stryker mutate globs (diff against ${base}): nothing to mutate.`,
    );
  } else {
    announce(selection, log);
  }
  if (outputPath) {
    appendFileSync(
      outputPath,
      `selection=${JSON.stringify(selection)}\nfiles=${JSON.stringify(selection.files)}\n`,
    );
  }
  return EXIT_OK;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
