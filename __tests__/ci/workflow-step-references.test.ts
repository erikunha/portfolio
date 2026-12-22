import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS = join(process.cwd(), '.github/workflows');
const STEP_REFERENCE = /\bsteps\.([A-Za-z_][\w-]*)/g;

interface Tolerant {
  'continue-on-error'?: unknown;
}

interface Step extends Tolerant {
  id?: string;
  name?: string;
}

interface Job extends Tolerant {
  outputs?: Record<string, string>;
  steps?: Step[];
}

const jobsOf = (text: string): [string, Job][] =>
  Object.entries((parse(text) as { jobs?: Record<string, Job> }).jobs ?? {});

const referencesIn = (value: unknown): string[] =>
  [...(JSON.stringify(value) ?? '').matchAll(STEP_REFERENCE)].map(([, id]) => id ?? '');

function brokenReferences(text: string): string[] {
  return jobsOf(text).flatMap(([jobId, job]) => {
    const seen = new Set<string>();
    const missing: string[] = [];
    const check = (where: string, value: unknown) => {
      for (const id of referencesIn(value)) if (!seen.has(id)) missing.push(`${where}: ${id}`);
    };
    for (const [index, step] of (job.steps ?? []).entries()) {
      check(`${jobId} / ${step.name ?? `step ${index + 1}`}`, step);
      if (step.id) seen.add(step.id);
    }
    check(`${jobId} / outputs`, job.outputs);
    return missing;
  });
}

function toleratedFailures(text: string): string[] {
  const tolerates = (owner: Tolerant) => (owner['continue-on-error'] ?? false) !== false;
  return jobsOf(text).flatMap(([jobId, job]) => [
    ...(tolerates(job) ? [jobId] : []),
    ...(job.steps ?? []).filter(tolerates).map((step) => `${jobId} / ${step.name}`),
  ]);
}

const files = readdirSync(WORKFLOWS).filter((file) => file.endsWith('.yml'));
const read = (file: string) => readFileSync(join(WORKFLOWS, file), 'utf8');

function edited(file: string, from: string, to: string): string {
  const text = read(file);
  expect(text.split(from), `${from} appears once in ${file}`).toHaveLength(2);
  return text.replace(from, to);
}

const TIMED_STEP = '      - name: Run timed e2e specs alone (one worker, one shard)\n';

describe('the steps a workflow step refers to', () => {
  it.each(files)('all come earlier in the same job of %s', (file) => {
    expect(
      brokenReferences(read(file)),
      'a condition on a step that does not exist is never true, so its step is skipped and the job stays green',
    ).toEqual([]);
  });

  it('are missed when the timed browser step waits for an id nobody declares', () => {
    expect(brokenReferences(edited('ci.yml', '        id: server\n', ''))).toEqual([
      'e2e-functional / Run timed e2e specs alone (one worker, one shard): server',
    ]);
  });
});

describe('the failures a workflow tolerates', () => {
  it('are only report downloads, a comment, an upload and the search engine ping', () => {
    const tolerated = files.flatMap((file) =>
      toleratedFailures(read(file)).map((where) => `${file}: ${where}`),
    );
    expect(tolerated.sort(), 'a check that tolerates its own failure blocks nothing').toEqual([
      'ci.yml: coverage-comment / Download coverage report',
      'ci.yml: coverage-comment / Post coverage comment',
      'ci.yml: semgrep / Upload SARIF to code-scanning',
      'mutation.yml: changed-files / Download the part reports',
      'mutation.yml: mutation-score / Download the shard reports',
      'smoke.yml: indexnow',
    ]);
  });

  it('would name the timed browser step', () => {
    const text = edited('ci.yml', TIMED_STEP, `${TIMED_STEP}        continue-on-error: true\n`);

    expect(toleratedFailures(text)).toContain(
      'e2e-functional / Run timed e2e specs alone (one worker, one shard)',
    );
  });
});
