import { appendFileSync, readFileSync } from 'node:fs';
import { isMain } from '../lib/is-main.ts';
import {
  announce,
  EXIT_INFRA,
  EXIT_OK,
  readBase,
  type Selection,
  selectFromDiff,
} from './check-mutation-changed.ts';
import {
  coversWholeFile,
  MUTANTS_PER_PART,
  type PlannedPart,
  partLabel,
  type SourceRecord,
  splitSource,
} from './mutation-changed-split.ts';

interface PlanOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
  outputPath?: string | undefined;
}

export interface Plan extends Selection {
  sources: Record<string, SourceRecord>;
  parts: PlannedPart[];
}

const ARGV_OFFSET = 2;

async function planParts(selection: Selection): Promise<Plan> {
  const plan: Plan = { ...selection, sources: {}, parts: [] };
  for (const file of selection.files) {
    const { source, parts } = await splitSource(file, readFileSync(file, 'utf8'));
    plan.sources[file] = source;
    plan.parts.push(...parts);
  }
  return plan;
}

function matrixOf({ sources, parts }: Plan) {
  return parts.map((part) => {
    const lines = sources[part.file]?.lines ?? 0;
    return {
      file: part.file,
      label: partLabel(part.file, part, lines),
      lines: coversWholeFile(part, lines) ? '' : `${part.start}-${part.end}`,
    };
  });
}

function describeParts({ sources, parts }: Plan, log: (message: string) => void): void {
  for (const part of parts) {
    const label = partLabel(part.file, part, sources[part.file]?.lines ?? 0);
    log(`[mutation-changed-plan] one job for ${label}: ${part.mutants} mutant(s)`);
    if (part.mutants > MUTANTS_PER_PART) {
      log(
        `[mutation-changed-plan] ${label} stays one part above the limit of ${MUTANTS_PER_PART} mutants: it cannot be cut further (one top-level statement, or a Stryker comment)`,
      );
    }
  }
}

export async function main(
  argv: string[],
  {
    log = console.log,
    err = console.error,
    outputPath = process.env.GITHUB_OUTPUT,
  }: PlanOptions = {},
): Promise<number> {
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
  let plan: Plan;
  try {
    plan = await planParts(selection);
  } catch (error) {
    err(
      `[mutation-changed-plan] INFRA: cannot split the changed files: ${(error as Error).message}`,
    );
    return EXIT_INFRA;
  }
  describeParts(plan, log);
  if (outputPath) {
    appendFileSync(
      outputPath,
      `selection=${JSON.stringify(plan)}\nparts=${JSON.stringify(matrixOf(plan))}\n`,
    );
  }
  return EXIT_OK;
}

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(ARGV_OFFSET)));
