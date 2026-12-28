import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS_FOLDER = join(process.cwd(), '.github', 'workflows');
const CHECKOUT_ACTION = 'actions/checkout@';
const WHOLE_HISTORY = 0;
const HISTORY_WITHOUT_FILE_CONTENTS = 'blob:none';
const JOBS_THAT_READ_EVERY_OLD_FILE = ['ci.yml gitleaks'];

interface Step {
  uses?: string;
  with?: { 'fetch-depth'?: number; filter?: string };
}

interface Workflow {
  jobs: Record<string, { steps?: Step[] }>;
}

// behavioral-test-allow: the artifact under test IS the workflow file; how GitHub runs it has no runtime surface in this repository.
const load = (name: string): Workflow =>
  parse(readFileSync(join(WORKFLOWS_FOLDER, name), 'utf8')) as Workflow;

const wholeHistoryCheckouts = readdirSync(WORKFLOWS_FOLDER)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) =>
    Object.entries(load(name).jobs).flatMap(([job, { steps = [] }]) =>
      steps
        .filter((step) => step.uses?.startsWith(CHECKOUT_ACTION))
        .filter((step) => Number(step.with?.['fetch-depth']) === WHOLE_HISTORY)
        .map((step) => ({ job: `${name} ${job}`, filter: step.with?.filter })),
    ),
  );

describe('a checkout of the whole history', () => {
  it('downloads old file contents only in the job that scans every one of them', () => {
    expect(
      wholeHistoryCheckouts
        .filter(({ filter }) => filter !== HISTORY_WITHOUT_FILE_CONTENTS)
        .map(({ job }) => job),
      `add "filter: ${HISTORY_WITHOUT_FILE_CONTENTS}" under "with": commits and file names stay, git fetches an old file when a command reads it, and the download that can stall is about a hundredth of the size. Without "fetch-depth: 0" when the job reads no history at all`,
    ).toEqual(JOBS_THAT_READ_EVERY_OLD_FILE);
  });
});
