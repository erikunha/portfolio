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

const files = readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file));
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
      'e2e-functional / Run selected timed page specs: server',
    ]);
  });
});

describe('the failures a workflow tolerates', () => {
  it('are only report downloads, a comment, an upload, the page listing and the search engine ping', () => {
    const tolerated = files.flatMap((file) =>
      toleratedFailures(read(file)).map((where) => `${file}: ${where}`),
    );
    expect(tolerated.sort(), 'a check that tolerates its own failure blocks nothing').toEqual([
      'ci.yml: coverage-comment / Download coverage report',
      'ci.yml: coverage-comment / Post coverage comment',
      'ci.yml: detect-changes / Install the dependencies the listing needs',
      'ci.yml: detect-changes / Plan again, listing the shards that did not pass',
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

const SECRET_REFERENCE = /\bsecrets\.([A-Za-z_]\w*)/gi;
const UNNAMED_SECRET =
  /\bsecrets:\s*['"]?inherit\b|\bsecrets\s*\[|\bsecrets\.\*|toJSON\(\s*secrets\s*\)/i;

const PULL_REQUEST_EVENT = /^(pull_request|issue_comment)/;

const eventsOf = (on: unknown): string[] => {
  if (typeof on === 'string') return [on];
  return Array.isArray(on) ? on.map(String) : Object.keys(on as object);
};

const secretsIn = (text: string): string[] => [
  ...new Set([...text.matchAll(SECRET_REFERENCE)].map(([, name]) => name ?? '')),
  ...(UNNAMED_SECRET.test(text) ? ['not named'] : []),
];

function secretsOfPullRequests(sources: [string, string][]): Record<string, string[]> {
  const found = sources
    .filter(([, text]) =>
      eventsOf((parse(text) as { on: unknown }).on).some((event) => PULL_REQUEST_EVENT.test(event)),
    )
    .map(([file, text]): [string, string[]] => [file, secretsIn(text).sort()]);
  return Object.fromEntries(found.filter(([, names]) => names.length > 0));
}

describe('the secrets a pull request workflow reads', () => {
  it('are only the ones listed here', () => {
    expect(
      secretsOfPullRequests(files.map((file) => [file, read(file)])),
      'code from a pull request runs with these; a store or mail credential here can reach production',
    ).toEqual({
      'ai-eval.yml': ['AI_GATEWAY_API_KEY_BUILD'],
      'ci.yml': ['ARGOS_TOKEN', 'GITHUB_TOKEN'],
      'claude-review.yml': ['CLAUDE_CODE_OAUTH_TOKEN', 'GITHUB_TOKEN'],
      'claude.yml': ['CLAUDE_CODE_OAUTH_TOKEN'],
      'high-risk-label.yml': ['GITHUB_TOKEN'],
      'mutation.yml': ['GITHUB_TOKEN'],
    });
  });

  it('would name a Redis credential given to the build', () => {
    const salt = '          E2E_LINKS_FEED_FIXTURE: tests/e2e/fixtures/links-feed.json\n';
    const text = edited(
      'ci.yml',
      `        run: pnpm build\n        env:\n          DEPLOY_SALT: ci-build-salt\n${salt}`,
      `        run: pnpm build\n        env:\n          REDIS: \${{ secrets.REDIS_TOKEN }}\n${salt}`,
    );

    expect(secretsOfPullRequests([['ci.yml', text]])['ci.yml']).toContain('REDIS_TOKEN');
  });

  it.each([
    ["on: pull_request\njobs: { a: { secrets: 'inherit' } }", 'not named'],
    [`on: pull_request\nenv: { A: "\${{ toJSON(secrets.*) }}" }`, 'not named'],
    [`on: pull_request\nenv: { A: "\${{ SECRETS.REDIS_TOKEN }}" }`, 'REDIS_TOKEN'],
    [`on: issue_comment\nenv: { A: "\${{ secrets.REDIS_TOKEN }}" }`, 'REDIS_TOKEN'],
  ])('would name the secret in %j', (text, name) => {
    expect(secretsOfPullRequests([['new.yaml', text]])['new.yaml']).toEqual([name]);
  });

  it.each(['on: pull_request', 'on: [push, pull_request]', 'on:\n  pull_request_target:'])(
    'are found whatever way the workflow names its events: %j',
    (events) => {
      const text = `${events}\nenv:\n  KEY: \${{ secrets.KEY }}\n`;

      expect(secretsOfPullRequests([['new.yml', text]])).toEqual({ 'new.yml': ['KEY'] });
    },
  );

  it.each(['secrets: inherit', "env: secrets['KEY']", 'env: toJSON(secrets)'])(
    'are reported when a workflow takes them without a name: %s',
    (line) => {
      const text = `on: pull_request\njobs:\n  a:\n    ${line}\n`;

      expect(secretsOfPullRequests([['new.yml', text]])).toEqual({ 'new.yml': ['not named'] });
    },
  );
});
