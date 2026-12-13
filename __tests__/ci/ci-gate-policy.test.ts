import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 10_000;
const REPOSITORY = 'owner/portfolio';
const FORK_REPOSITORY = 'someone/portfolio';
const MAIN_REF = 'refs/heads/main';
const PULL_REQUEST_REF = 'refs/pull/7/merge';
const GATE_JOB = 'ci-gate';

interface Step {
  name?: string;
  run?: string;
  env?: Record<string, string>;
}

interface Job {
  if?: string;
  needs?: string[] | string;
  steps?: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
}

interface Need {
  result: string;
  outputs: Record<string, string>;
}

interface Scenario {
  event: string;
  ref: string;
  headRepository?: string;
  app?: string;
  ui?: string;
  contact?: string;
}

interface Context {
  github: Record<string, unknown>;
  needs: Record<string, Need>;
}

const workflow = parse(
  readFileSync(`${process.cwd()}/.github/workflows/ci.yml`, 'utf8'),
) as Workflow;
const gateJob = workflow.jobs[GATE_JOB] as Job;
const gateNeeds = [gateJob.needs ?? []].flat();
const gateStep = (gateJob.steps ?? [])[0] as Step;

const ALWAYS = [
  'detect-changes',
  'quality-fast',
  'typecheck',
  'unit',
  'test',
  'unit-coverage',
  'build',
  'semgrep',
  'gitleaks',
];
const PERFORMANCE = ['performance', 'performance-desktop', 'performance-mobile'];
const EXPENSIVE = [...PERFORMANCE, 'e2e-functional', 'e2e-visual-chromium'];
const CONTACT_REDIS = 'contact-redis';

const SCENARIOS: Record<string, { scenario: Scenario; runs: string[] }> = {
  'same-repository pull request with app and ui': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      app: 'true',
      ui: 'true',
      contact: 'true',
    },
    runs: [...ALWAYS, 'dependency-review', 'coverage-comment', ...EXPENSIVE, CONTACT_REDIS],
  },
  'pull request with app only': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      app: 'true',
      ui: 'false',
      contact: 'false',
    },
    runs: [...ALWAYS, 'dependency-review', 'coverage-comment', ...PERFORMANCE, 'e2e-functional'],
  },
  'pull request with ui only': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      app: 'false',
      ui: 'true',
      contact: 'false',
    },
    runs: [...ALWAYS, 'dependency-review', 'coverage-comment', 'e2e-visual-chromium'],
  },
  'pull request with contact only': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      app: 'false',
      ui: 'false',
      contact: 'true',
    },
    runs: [...ALWAYS, 'dependency-review', 'coverage-comment', CONTACT_REDIS],
  },
  'pull request with neither app nor ui': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      app: 'false',
      ui: 'false',
      contact: 'false',
    },
    runs: [...ALWAYS, 'dependency-review', 'coverage-comment'],
  },
  'fork pull request with app and ui': {
    scenario: {
      event: 'pull_request',
      ref: PULL_REQUEST_REF,
      headRepository: FORK_REPOSITORY,
      app: 'true',
      ui: 'true',
      contact: 'true',
    },
    runs: [...ALWAYS, 'dependency-review', ...EXPENSIVE, CONTACT_REDIS],
  },
  'push to main': {
    scenario: { event: 'push', ref: MAIN_REF, app: 'true', ui: 'true', contact: 'true' },
    runs: [...ALWAYS, 'attest-build', ...EXPENSIVE, CONTACT_REDIS],
  },
  'workflow_dispatch on main': {
    scenario: {
      event: 'workflow_dispatch',
      ref: MAIN_REF,
      app: 'true',
      ui: 'true',
      contact: 'true',
    },
    runs: [...ALWAYS, 'attest-build', ...EXPENSIVE, CONTACT_REDIS],
  },
  'workflow_dispatch on a branch': {
    scenario: {
      event: 'workflow_dispatch',
      ref: 'refs/heads/ci/branch',
      app: 'true',
      ui: 'true',
      contact: 'true',
    },
    runs: [...ALWAYS, ...EXPENSIVE, CONTACT_REDIS],
  },
};

type Value = string | number | boolean | null | object;

const expression = (inner: string): string => `\${{ ${inner} }}`;

const TOKEN = /\s*(?:(==|!=|&&|\|\||!|\(|\)|,)|'((?:[^']|'')*)'|([A-Za-z_][\w.-]*))/y;

interface Token {
  kind: 'op' | 'string' | 'name';
  text: string;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (source.slice(TOKEN.lastIndex).trim() !== '') {
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) throw new Error(`unsupported expression syntax at ${start} in: ${source}`);
    if (match[1] !== undefined) tokens.push({ kind: 'op', text: match[1] });
    else if (match[2] !== undefined)
      tokens.push({ kind: 'string', text: match[2].replaceAll("''", "'") });
    else tokens.push({ kind: 'name', text: match[3] ?? '' });
  }
  return tokens;
}

function lookup(context: Context, path: string): Value {
  let value: unknown = context;
  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return null;
    value = (value as Record<string, unknown>)[key];
  }
  return (value ?? null) as Value;
}

function looseEquals(a: Value, b: Value): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

function evaluate(source: string, context: Context): Value {
  const tokens = tokenize(source);
  let at = 0;
  const peek = (text: string) => tokens[at]?.kind === 'op' && tokens[at]?.text === text;
  const take = (text: string) => {
    if (!peek(text)) throw new Error(`expected ${text} in: ${source}`);
    at += 1;
  };
  const primary = (): Value => {
    const token = tokens[at];
    if (!token) throw new Error(`unexpected end of: ${source}`);
    at += 1;
    if (token.kind === 'string') return token.text;
    if (token.kind === 'op' && token.text === '(') {
      const inner = or();
      take(')');
      return inner;
    }
    if (token.kind !== 'name') throw new Error(`unexpected ${token.text} in: ${source}`);
    if (token.text === 'true' || token.text === 'false') return token.text === 'true';
    if (token.text === 'null') return null;
    if (!peek('(')) return lookup(context, token.text);
    take('(');
    const args: Value[] = [];
    while (!peek(')')) {
      args.push(or());
      if (!peek(')')) take(',');
    }
    take(')');
    if (token.text === 'always' && args.length === 0) return true;
    if (token.text === 'toJSON' && args.length === 1) return JSON.stringify(args[0], null, 2);
    throw new Error(`unsupported function ${token.text} in: ${source}`);
  };
  const unary = (): Value => {
    if (peek('!')) {
      take('!');
      return !unary();
    }
    return primary();
  };
  const equality = (): Value => {
    const left = unary();
    if (peek('==')) {
      take('==');
      return looseEquals(left, unary());
    }
    if (peek('!=')) {
      take('!=');
      return !looseEquals(left, unary());
    }
    return left;
  };
  const and = (): Value => {
    let left = equality();
    while (peek('&&')) {
      take('&&');
      const right = equality();
      left = left ? right : left;
    }
    return left;
  };
  const or = (): Value => {
    let left = and();
    while (peek('||')) {
      take('||');
      const right = and();
      left = left ? left : right;
    }
    return left;
  };
  const value = or();
  if (at !== tokens.length) throw new Error(`trailing tokens in: ${source}`);
  return value;
}

function interpolate(template: string, context: Context): string {
  return template.replace(/\$\{\{(.*?)\}\}/g, (_, source: string) => {
    const value = evaluate(source, context);
    if (value === null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
}

function githubContext(scenario: Scenario): Record<string, unknown> {
  const pullRequest =
    scenario.event === 'pull_request'
      ? { head: { repo: { full_name: scenario.headRepository ?? REPOSITORY } } }
      : undefined;
  return {
    event_name: scenario.event,
    ref: scenario.ref,
    repository: REPOSITORY,
    event: pullRequest ? { pull_request: pullRequest } : {},
  };
}

function detectChangesOutputs(scenario: Scenario): Record<string, string> {
  const outputs: Record<string, string> = { ai: 'false' };
  if (scenario.app !== undefined) outputs.app = scenario.app;
  if (scenario.ui !== undefined) outputs.ui = scenario.ui;
  if (scenario.contact !== undefined) outputs.contact = scenario.contact;
  return outputs;
}

function jobRuns(job: string, scenario: Scenario): boolean {
  const condition = workflow.jobs[job]?.if;
  if (condition === undefined) return true;
  const context: Context = {
    github: githubContext(scenario),
    needs: { 'detect-changes': { result: 'success', outputs: detectChangesOutputs(scenario) } },
  };
  return Boolean(evaluate(condition.replace(/^\$\{\{|\}\}$/g, ''), context));
}

function realisticNeeds(scenario: Scenario): Record<string, Need> {
  return Object.fromEntries(
    gateNeeds.map((job) => [
      job,
      {
        result: jobRuns(job, scenario) ? 'success' : 'skipped',
        outputs: job === 'detect-changes' ? detectChangesOutputs(scenario) : {},
      },
    ]),
  );
}

interface GateRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runGate(scenario: Scenario, needs: Record<string, Need>): Promise<GateRun> {
  const context: Context = { github: githubContext(scenario), needs };
  const env: Record<string, string> = { PATH: process.env.PATH ?? '' };
  for (const [name, template] of Object.entries(gateStep.env ?? {})) {
    env[name] = interpolate(template, context);
  }
  return new Promise((resolve, reject) => {
    const child = spawn('bash', ['-e', '-c', gateStep.run ?? ''], {
      env: env as NodeJS.ProcessEnv,
      timeout: STEP_TIMEOUT_MS,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function withResult(
  needs: Record<string, Need>,
  job: string,
  result: string,
): Record<string, Need> {
  return { ...needs, [job]: { result, outputs: needs[job]?.outputs ?? {} } };
}

function without(needs: Record<string, Need>, job: string): Record<string, Need> {
  return Object.fromEntries(Object.entries(needs).filter(([name]) => name !== job));
}

const SAME_REPO_APP_UI = SCENARIOS['same-repository pull request with app and ui']
  ?.scenario as Scenario;
const PUSH_TO_MAIN = SCENARIOS['push to main']?.scenario as Scenario;

describe('the workflow expression model used by these cases', () => {
  const context: Context = {
    github: { event_name: 'pull_request', repository: REPOSITORY },
    needs: { 'detect-changes': { result: 'success', outputs: { app: 'true' } } },
  };

  it('evaluates the comparison, boolean and context forms the ci.yml conditions use', () => {
    expect(
      evaluate(
        "github.event_name != 'pull_request' || needs.detect-changes.outputs.app == 'true'",
        context,
      ),
    ).toBe(true);
    expect(
      evaluate(
        "github.event_name != 'pull_request' || needs.detect-changes.outputs.ui == 'true'",
        context,
      ),
    ).toBe(false);
    expect(evaluate('always()', context)).toBe(true);
    expect(interpolate(expression('github.repository'), context)).toBe(REPOSITORY);
  });

  it('refuses a construct it does not model, so a new condition shape fails loudly', () => {
    expect(() => evaluate("contains(github.ref, 'main')", context)).toThrow('unsupported function');
  });
});

describe('ci-gate topology: the workflow runs the jobs the policy names', () => {
  it('fans in exactly the jobs of the workflow except itself', () => {
    expect([...gateNeeds].sort()).toEqual(
      Object.keys(workflow.jobs)
        .filter((job) => job !== GATE_JOB)
        .sort(),
    );
  });

  it.each(Object.entries(SCENARIOS))(
    'a %s runs exactly the jobs the policy requires',
    (_name, { scenario, runs }) => {
      expect(gateNeeds.filter((job) => jobRuns(job, scenario)).sort()).toEqual([...runs].sort());
    },
  );
});

const NEITHER = SCENARIOS['pull request with neither app nor ui']?.scenario as Scenario;

describe.concurrent('ci-gate verdict', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each(Object.entries(SCENARIOS))(
    'passes a %s when every job it ran succeeded and the rest were skipped by their own condition',
    async (_name, { scenario }) => {
      const run = await runGate(scenario, realisticNeeds(scenario));
      expect(run.status).toBe(0);
      expect(run.stderr).toBe('');
    },
  );

  it.each(EXPENSIVE)(
    'blocks a same-repository pull request with app and ui true when %s alone is skipped, and names it',
    async (job) => {
      const run = await runGate(
        SAME_REPO_APP_UI,
        withResult(realisticNeeds(SAME_REPO_APP_UI), job, 'skipped'),
      );
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(job);
    },
  );

  it('passes a pull request with contact false that skipped contact-redis and blocks the same skip once contact is true', async () => {
    const quiet = await runGate(NEITHER, realisticNeeds(NEITHER));
    expect(realisticNeeds(NEITHER)[CONTACT_REDIS]?.result).toBe('skipped');
    expect(quiet.status).toBe(0);
    const contactScenario: Scenario = { ...NEITHER, contact: 'true' };
    const run = await runGate(
      contactScenario,
      withResult(realisticNeeds(contactScenario), CONTACT_REDIS, 'skipped'),
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(
      `${CONTACT_REDIS} is skipped, and this run requires it to succeed`,
    );
  });

  it('blocks a pull request with app and ui true that skipped every expensive job, naming each', async () => {
    let needs = realisticNeeds(SAME_REPO_APP_UI);
    for (const job of EXPENSIVE) needs = withResult(needs, job, 'skipped');
    const run = await runGate(SAME_REPO_APP_UI, needs);
    expect(run.status).toBe(1);
    for (const job of EXPENSIVE) expect(run.stderr).toContain(job);
  });

  it.each(
    Object.entries(SCENARIOS).flatMap(([name, { scenario, runs }]) =>
      runs.filter((job) => !ALWAYS.includes(job)).map((job) => [name, job, scenario] as const),
    ),
  )(
    'blocks a %s when the conditional job %s it requires is skipped',
    async (_name, job, scenario) => {
      const run = await runGate(scenario, withResult(realisticNeeds(scenario), job, 'skipped'));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(job);
    },
  );

  it.each(ALWAYS)('blocks a push when the always-run job %s is skipped', async (job) => {
    const run = await runGate(
      PUSH_TO_MAIN,
      withResult(realisticNeeds(PUSH_TO_MAIN), job, 'skipped'),
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(job);
  });

  it.each(gateNeeds)(
    'blocks a pull request whose needs object lacks %s, and names it',
    async (job) => {
      const run = await runGate(SAME_REPO_APP_UI, without(realisticNeeds(SAME_REPO_APP_UI), job));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(job);
    },
  );

  it.each(['test', 'performance', 'attest-build'])(
    'blocks a push whose needs object lacks %s, and names it',
    async (job) => {
      const run = await runGate(PUSH_TO_MAIN, without(realisticNeeds(PUSH_TO_MAIN), job));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(job);
    },
  );

  it.each(
    ['cancelled', 'failure'].flatMap((result) => gateNeeds.map((job) => [job, result] as const)),
  )(
    'blocks %s with result %s on a pull request where it is optional or required',
    async (job, result) => {
      const run = await runGate(NEITHER, withResult(realisticNeeds(NEITHER), job, result));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(job);
    },
  );

  it.each([
    ['app', ''],
    ['app', 'yes'],
    ['app', 'TRUE'],
    ['app', undefined],
    ['ui', ''],
    ['ui', 'yes'],
    ['ui', 'TRUE'],
    ['ui', undefined],
    ['contact', ''],
    ['contact', 'yes'],
    ['contact', 'TRUE'],
    ['contact', undefined],
  ])('blocks a pull request whose detect-changes output %s is %j', async (flag, value) => {
    const scenario: Scenario = { ...NEITHER, [flag]: value };
    if (value === undefined) delete scenario[flag as 'app' | 'ui' | 'contact'];
    const run = await runGate(scenario, realisticNeeds(scenario));
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(`detect-changes output ${flag}`);
  });

  it.each(['schedule', ''])('blocks an event the policy does not model (%j)', async (event) => {
    const run = await runGate({ ...PUSH_TO_MAIN, event }, realisticNeeds(PUSH_TO_MAIN));
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('has no policy');
  });

  it('blocks a needs entry the policy does not model, so a new job cannot pass unjudged', async () => {
    const needs = {
      ...realisticNeeds(PUSH_TO_MAIN),
      'new-job': { result: 'success', outputs: {} },
    };
    const run = await runGate(PUSH_TO_MAIN, needs);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('new-job');
  });
});
