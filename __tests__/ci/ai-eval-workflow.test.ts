import { spawn } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { AI_EVAL_PROMPT_BASELINE } from '@/scripts/ci/ai-eval-inputs';

// behavioral-test-allow: the artifact under test IS the workflow file; the trigger, the step wiring and the token scope of the job are properties of its YAML. The step scripts themselves run below under bash against a fake gh.
interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  outputs?: Record<string, string>;
  steps?: Step[];
}

interface Workflow {
  on?: Record<string, { types?: string[] } | null>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  jobs: Record<string, Job>;
}

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const LABEL = 'ai-eval';
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const REF = 'refs/pull/7/merge';
const HOW_TO_EVALUATE =
  'add the ai-eval label (remove it first if it is already on) to evaluate it, about US$1';
const NEVER_MESSAGE = `::notice::LLM content ${HASH} was never evaluated on this pull request; ${HOW_TO_EVALUATE}`;
const FAILED_MESSAGE = `::error::LLM content ${HASH} last failed; ${HOW_TO_EVALUATE}`;
const HEAD_SHA = 'c'.repeat(40);
const RUN_URL = 'https://github.com/o/r/actions/runs/500';
const STATUS_CONTEXT = 'AI Eval';
const STATUS_DESCRIPTION_LIMIT = 140;
const FORK_TEST = 'github.event.pull_request.head.repo.full_name';
const SAME_REPOSITORY = `${FORK_TEST} == github.repository && github.event.pull_request.base.ref == 'main'`;
const UNWRITTEN =
  "needs.status-start.outputs.written != 'true' && needs.status-result.outputs.written != 'true'";
const MARKER_SCRIPT = 'source "$GITHUB_WORKSPACE/scripts/ci/ai-eval-markers.sh"';
const expression = (body: string): string => ['${{', body, '}}'].join(' ');
const QUEUE = `ai-eval-${expression('github.event.pull_request.number')}`;

const text = readFileSync(join(process.cwd(), '.github', 'workflows', 'ai-eval.yml'), 'utf8');
const workflow = parse(text) as Workflow;
const needed = workflow.jobs.needed;
const paid = workflow.jobs['paid-run'];
const neededSteps = needed?.steps ?? [];
const paidSteps = paid?.steps ?? [];
const allSteps = Object.values(workflow.jobs).flatMap((each) => each.steps ?? []);
const byId = (id: string): Step | undefined => allSteps.find((step) => step.id === id);
const scriptOf = (id: string): string => byId(id)?.run ?? '';

interface Cache {
  key: string;
  ref?: string;
  created_at?: string;
}

interface Fixture {
  pull?: unknown;
  open?: unknown[];
  caches?: Cache[];
  cachesBody?: unknown;
  failPaths?: string[];
  failKeys?: string[];
  answer?: string;
}

// A fake gh for the documented REST calls only: GET pulls/{number}, GET actions/caches (key is a
// key or a prefix, ref narrows to one ref) and POST statuses/{sha}, which it records. --jq runs
// through jq, as gh does through its built-in jq.
const FAKE_GH_ROUTES = `
def reply(kind; text): kind + "\\n" + text;
def refuse(message): message + "\\n" | halt_error(1);
(env.STUB_ARGV | split("\\u001f") | .[1:-1]) as $args
| (reduce $args[] as $arg ({method: "GET", path: "", jq: "", fields: {}, next: null};
    if .next == "-X" then .method = $arg | .next = null
    elif .next == "-f" or .next == "-F" then
      ($arg | index("=") // length) as $at
      | .fields[$arg[:$at]] = $arg[$at + 1:] | .next = null
    elif .next == "--jq" then .jq = $arg | .next = null
    elif $arg == "--paginate" then .
    elif $arg == "-X" or $arg == "-f" or $arg == "-F" or $arg == "--jq" then .next = $arg
    else .path = $arg
    end)) as $call
| $call.path as $path
| ($call.fields.key // "") as $key
| . as $fixture
| if any($fixture.failPaths[]?; . as $tail | $path | endswith($tail))
    or any($fixture.failKeys[]?; . as $lead | $key | startswith($lead))
  then refuse("HTTP 502: Bad Gateway")
  elif $fixture | has("answer") then reply("raw"; $fixture.answer)
  elif $call.method == "POST" and ($path | test("^repos/[^/]+/[^/]+/statuses/[0-9a-f]{40}$"))
  then reply("post"; {path: $path} + $call.fields | tojson)
  else
    (if $call.method != "GET" then refuse("HTTP 404: Not Found")
     elif $path | test("^repos/[^/]+/[^/]+/pulls[?]state=open&base=main&per_page=100$")
     then $fixture.open // []
     elif $path | test("^repos/[^/]+/[^/]+/pulls/[0-9]+$")
     then if $fixture | has("pull") then $fixture.pull else refuse("no pull in the fixture") end
     elif $path | test("^repos/[^/]+/[^/]+/actions/caches$")
     then
       [$fixture.caches[]?
         | select(($key == "" or (.key | startswith($key)))
           and (($call.fields.ref // "") == "" or .ref == $call.fields.ref))] as $all
       | if $fixture | has("cachesBody") then $fixture.cachesBody
         else {
           total_count: ($all | length),
           actions_caches: $all[:($call.fields.per_page // "30" | tonumber)]
         }
         end
     else refuse("HTTP 404: Not Found")
     end) as $body
    | reply(if $call.jq == "" then "body" else "query" end; $body | tojson)
  end
`;

const FAKE_GH = `#!/bin/sh
printf '%s\\n' "$*" >> "$STUB_CALLS"
[ "$1" = api ] || exit 64
reply=$(STUB_ARGV="$(printf '%s\\037' "$@")" jq -j -f "$0.jq" "$STUB_FIXTURE" && printf .) || exit 1
reply=\${reply%.}
newline='
'
kind=\${reply%%"$newline"*}
text=\${reply#*"$newline"}
case $kind in
  post) printf '%s\\n' "$text" >> "$STUB_CALLS.posts"; printf '{}' ;;
  query)
    while [ "$1" != --jq ]; do shift; done
    printf '%s' "$text" | jq -r "$2" || exit 1
    ;;
  *) printf '%s' "$text" ;;
esac
`;

interface Result {
  status: number;
  log: string;
  outputs: Record<string, string>;
  calls: string[];
  posts?: Record<string, string>[];
}

// The fake binaries are the same for every case, so they are written once per file.
let sharedDir = '';
let sharedBin = '';
beforeAll(() => {
  sharedDir = mkdtempSync(join(tmpdir(), 'ai-eval-bin-'));
  sharedBin = join(sharedDir, 'bin');
  mkdirSync(sharedBin);
  writeFileSync(join(sharedBin, 'gh'), FAKE_GH);
  writeFileSync(join(sharedBin, 'gh.jq'), FAKE_GH_ROUTES);
  writeFileSync(join(sharedBin, 'sleep'), `#!/bin/sh\necho "sleep $*" >> "$STUB_CALLS"\n`);
  chmodSync(join(sharedBin, 'gh'), 0o755);
  chmodSync(join(sharedBin, 'sleep'), 0o755);
});
afterAll(() => {
  rmSync(sharedDir, { recursive: true, force: true });
});

interface Spawned {
  status: number | null;
  output: string;
}

function runBash(script: string, cwd: string, env: NodeJS.ProcessEnv): Promise<Spawned> {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-e', '-c', script], { cwd, env });
    child.stdin.end();
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.on('error', () => resolve({ status: -1, output }));
    child.on('close', (status) => resolve({ status, output }));
  });
}

async function runStep(
  id: string,
  env: Record<string, string>,
  fixture: Fixture = {},
): Promise<Result> {
  // Every case gets its own temp dir for its output, call log and fixture, so cases can run concurrently.
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-step-'));
  const output = join(dir, 'gh_output');
  const calls = join(dir, 'calls');
  const fixtureFile = join(dir, 'fixture.json');
  try {
    writeFileSync(fixtureFile, JSON.stringify(fixture));
    writeFileSync(calls, '');
    // Functions win over PATH, so a gh or sleep earlier on a developer PATH cannot shadow the fakes.
    const fakes = `gh() { "${sharedBin}/gh" "$@"; }\nsleep() { "${sharedBin}/sleep" "$@"; }\n`;
    const result = await runBash(`${fakes}${scriptOf(id)}`, dir, {
      NODE_ENV: 'test',
      PATH: `${sharedBin}:${process.env.PATH ?? ''}`,
      GITHUB_OUTPUT: output,
      STUB_CALLS: calls,
      STUB_FIXTURE: fixtureFile,
      GITHUB_WORKSPACE: process.cwd(),
      ...env,
    });
    const written = existsSync(output) ? readFileSync(output, 'utf8') : '';
    return {
      status: result.status ?? -1,
      log: result.output,
      outputs: Object.fromEntries(
        written
          .split('\n')
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      ),
      calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean),
      posts: existsSync(`${calls}.posts`)
        ? readFileSync(`${calls}.posts`, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as Record<string, string>)
        : [],
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('ai-eval.yml reports the AI Eval required check', () => {
  it('fires on every pull request event that changes the head, the label or the base, and on nothing else', () => {
    expect(Object.keys(workflow.on ?? {})).toEqual(['pull_request']);
    expect(workflow.on?.pull_request?.types).toEqual([
      'opened',
      'synchronize',
      'reopened',
      'labeled',
      'edited',
    ]);
  });

  it('asks on every event whether an eval is needed, and pays in a second job', () => {
    expect(Object.keys(workflow.jobs)).toEqual([
      'status-start',
      'needed',
      'paid-run',
      'status-result',
      'status-guard',
    ]);
    expect(needed).not.toHaveProperty('if');
    expect(needed).not.toHaveProperty('needs');
    expect(paid?.needs).toBe('needed');
    expect(paid?.if).toBe("needs.needed.outputs.verdict == 'run'");
    for (const each of Object.values(workflow.jobs)) {
      expect(each).not.toHaveProperty('continue-on-error');
      expect(each).not.toHaveProperty('strategy');
    }
  });

  it('gives every job a plain name, so a skipped job never shows a template', () => {
    expect(Object.entries(workflow.jobs).map(([id, each]) => [id, each.name])).toEqual([
      ['status-start', 'AI Eval status start'],
      ['needed', 'AI Eval needed?'],
      ['paid-run', 'AI Eval paid run'],
      ['status-result', 'AI Eval status result'],
      [
        'status-guard',
        expression(
          `github.event.pull_request.base.ref == 'main' && ${UNWRITTEN} && 'AI Eval' || 'AI Eval guard'`,
        ),
      ],
    ]);
  });

  it('evaluates the one computed name, because the job that has it is never skipped', () => {
    const guard = workflow.jobs['status-guard'];
    expect(guard?.if).toBe('always()');
    expect(guard?.needs).toEqual(['status-start', 'needed', 'paid-run', 'status-result']);
    expect(guard?.permissions).toEqual({});
    for (const [id, step] of [
      ['status-start', 'pending'],
      ['status-result', 'report'],
    ] as const) {
      expect(workflow.jobs[id]?.outputs).toEqual({
        written: expression(`steps.${step}.outputs.written`),
      });
    }
    expect(byId('guard')?.env).toEqual({
      BASE_REF: expression('github.event.pull_request.base.ref'),
      HEAD_REPO: expression('github.event.pull_request.head.repo.full_name'),
      REPO: expression('github.repository'),
      START_WRITTEN: expression('needs.status-start.outputs.written'),
      RESULT_WRITTEN: expression('needs.status-result.outputs.written'),
      DECIDE_RESULT: expression('needs.needed.result'),
      DECISION: expression('needs.needed.outputs.verdict'),
      PAID_RESULT: expression('needs.paid-run.result'),
    });
  });

  it('posts the status on same-repository pull requests only, pending first and the result last', () => {
    const start = workflow.jobs['status-start'];
    const result = workflow.jobs['status-result'];
    expect(start?.if).toBe(SAME_REPOSITORY);
    expect(start).not.toHaveProperty('needs');
    expect(result?.if).toBe(`always() && ${SAME_REPOSITORY}`);
    expect(result?.needs).toEqual(['status-start', 'needed', 'paid-run']);
    expect(needed?.outputs).toEqual({
      verdict: expression('steps.verdict.outputs.verdict'),
      hash: expression('steps.hash.outputs.hash'),
      seen: expression('steps.decide.outputs.seen'),
    });
    expect(paid?.outputs).toEqual({ verdict: expression('steps.paid-verdict.outputs.verdict') });
    expect(byId('report')?.env).toMatchObject({
      DECIDE_RESULT: expression('needs.needed.result'),
      DECISION: expression('needs.needed.outputs.verdict'),
      PAID_RESULT: expression('needs.paid-run.result'),
      PAID: expression('needs.paid-run.outputs.verdict'),
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
    expect(byId('pending')?.env).toMatchObject({
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
  });

  it('gives the deciding and paying jobs read scopes only, and the status jobs the status write only', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    for (const each of [needed, paid]) {
      expect(each?.permissions).toEqual({
        contents: 'read',
        actions: 'read',
        'pull-requests': 'read',
      });
    }
    for (const id of ['status-start', 'status-result']) {
      expect(workflow.jobs[id]?.permissions, id).toEqual({
        statuses: 'write',
        'pull-requests': 'read',
      });
    }
  });

  it('gives no write permission to a job that checks out, installs or runs pull request code', () => {
    const writers = Object.entries(workflow.jobs).filter(([, each]) =>
      Object.values(each.permissions ?? {}).includes('write'),
    );
    expect(writers.map(([id]) => id)).toEqual(['status-start', 'status-result']);
    for (const [id, each] of writers) {
      for (const step of each.steps ?? []) {
        expect(step, id).not.toHaveProperty('uses');
        expect(step.run, id).not.toMatch(/\b(node|pnpm|npm|npx|bash|sh|source)\b|\.\//);
        expect(JSON.stringify(step), id).not.toContain('secrets.');
      }
    }
  });

  it('holds one queue per pull request while deciding and while paying, so no job reads a run in progress', () => {
    expect(workflow).not.toHaveProperty('concurrency');
    for (const each of [needed, paid]) {
      expect(each?.concurrency).toEqual({ group: QUEUE, 'cancel-in-progress': false });
    }
    for (const id of ['status-start', 'status-result', 'status-guard']) {
      expect(workflow.jobs[id], id).not.toHaveProperty('concurrency');
    }
    expect(workflow.jobs['status-start']).not.toHaveProperty('needs');
  });

  it('reads and writes the eval markers only in the two jobs that hold the queue', () => {
    const touching = Object.entries(workflow.jobs).filter(([, each]) =>
      /actions\/caches?|ai-eval-markers|ai-eval-(ran|pass)-/.test(JSON.stringify(each)),
    );
    expect(touching.map(([id]) => id)).toEqual(['needed', 'paid-run']);
    for (const [id, each] of touching) expect(each.concurrency?.group, id).toBe(QUEUE);
  });

  it('gives every step id once, so each script below is the one of its job', () => {
    const ids = allSteps.flatMap((step) => (step.id ? [step.id] : []));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('passes every event value to a script through env, never into the script body', () => {
    for (const step of allSteps) expect(step.run ?? '', step.name).not.toContain('${{');
  });

  it('never edits a label and never re-runs another workflow', () => {
    expect(text).not.toMatch(/remove-label|add-label|\/labels|DELETE|gh pr edit|gh run rerun/);
  });

  it('pins every action to a commit SHA', () => {
    const uses = allSteps.flatMap((step) => (step.uses ? [step.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) {
      expect(ref.startsWith('./') || /@[0-9a-f]{40}$/.test(ref), ref).toBe(true);
    }
  });
});

describe('ai-eval.yml step wiring', () => {
  const ifOf = (step: Step | undefined): string | undefined => step?.if;
  const checkoutOf = (list: Step[]) =>
    list.find((step) => step.uses?.startsWith('actions/checkout@'));
  const setupNode = neededSteps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  const setup = paidSteps.find((step) => step.uses === './.github/actions/setup');
  const saves = paidSteps.filter((step) => step.uses?.startsWith('actions/cache/save@'));
  const startedWrite = paidSteps.find((step) => step.run?.includes('> .ai-eval-ran'));
  const passWrite = paidSteps.find((step) => step.run?.includes('> .ai-eval-pass'));
  const startedSave = saves.find((step) => String(step.with?.path) === '.ai-eval-ran');
  const passSave = saves.find((step) => String(step.with?.path) === '.ai-eval-pass');
  const token = `${expression('needs.needed.outputs.hash')}-${expression('github.run_id')}-${expression('github.run_attempt')}`;

  it('chains every deciding step on the answer of the guard before it', () => {
    expect(ifOf(byId('source'))).toBeUndefined();
    expect(ifOf(byId('pr'))).toBe("steps.source.outputs.continue == 'true'");
    for (const step of [checkoutOf(neededSteps), setupNode, byId('changes'), byId('llm')]) {
      expect(ifOf(step)).toBe("steps.pr.outputs.continue == 'true'");
    }
    for (const step of [byId('hash'), byId('base')]) {
      expect(ifOf(step)).toBe("steps.llm.outputs.continue == 'true'");
    }
    expect(ifOf(byId('decide'))).toBe("steps.base.outputs.continue == 'true'");
    expect(ifOf(byId('verdict'))).toBe('always()');
    expect(neededSteps.at(-1)).toBe(byId('verdict'));
  });

  it('chains every paying step on the check made before paying', () => {
    expect(ifOf(checkoutOf(paidSteps))).toBeUndefined();
    expect(ifOf(byId('pay'))).toBeUndefined();
    for (const step of [startedWrite, startedSave, byId('started'), setup, byId('eval')]) {
      expect(ifOf(step)).toBe("steps.pay.outputs.pay == 'true'");
    }
    for (const step of [passWrite, passSave]) {
      expect(ifOf(step)).toBe("steps.eval.outcome == 'success'");
    }
    expect(ifOf(byId('paid-verdict'))).toBe('always()');
  });

  it('checks again, then confirms the started marker before paying, and pays before saving the pass marker', () => {
    const order = [
      checkoutOf(paidSteps),
      byId('pay'),
      startedWrite,
      startedSave,
      byId('started'),
      setup,
      byId('eval'),
      passWrite,
      passSave,
      byId('paid-verdict'),
    ].map((step) => paidSteps.indexOf(step as Step));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(paidSteps.at(-1)).toBe(byId('paid-verdict'));
  });

  it('decides without installing anything, and installs only in the paying job', () => {
    expect(neededSteps.filter((step) => step.uses === './.github/actions/setup')).toEqual([]);
    expect(JSON.stringify(neededSteps)).not.toMatch(/\bpnpm\b|\bnpm\b/);
    expect(setup).toBeDefined();
  });

  it('hashes and evaluates the head commit, not the merge commit, with the full history', () => {
    for (const list of [neededSteps, paidSteps]) {
      expect(checkoutOf(list)?.with).toMatchObject({
        ref: expression('github.event.pull_request.head.sha'),
        'fetch-depth': 0,
        'persist-credentials': false,
      });
      expect(list.filter((step) => step.uses?.startsWith('actions/checkout@'))).toHaveLength(1);
    }
  });

  it('asks detect-changes about the diff against the base, and hashes with the script over the same paths', () => {
    expect(byId('changes')?.run).toBe('node scripts/ci/detect-changes.ts');
    expect(byId('changes')?.env).toEqual({
      EVENT_NAME: expression('github.event_name'),
      BASE_SHA: expression('github.event.pull_request.base.sha'),
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
    expect(byId('llm')?.env?.AI_CHANGED).toBe(expression('steps.changes.outputs.ai'));
    expect(byId('hash')?.run).toBe('node scripts/ci/ai-eval-hash.ts');
    expect(text).not.toContain('hashFiles(');
    expect(text).not.toContain('features/ask/');
  });

  it('saves one started and one pass marker per run attempt, under the hash the decision used', () => {
    expect(saves).toHaveLength(2);
    expect(startedSave?.with?.key).toBe(`ai-eval-ran-${token}`);
    expect(passSave?.with?.key).toBe(`ai-eval-pass-${token}`);
    expect(byId('started')?.env?.STARTED_KEY).toBe(`ai-eval-ran-${token}`);
    expect(byId('decide')?.env?.CONTENT_HASH).toBe(expression('steps.hash.outputs.hash'));
    expect(byId('pay')?.env).toEqual({
      GH_TOKEN: expression('github.token'),
      REPO: expression('github.repository'),
      PR_NUMBER: expression('github.event.pull_request.number'),
      REF: expression('github.ref'),
      CONTENT_HASH: expression('needs.needed.outputs.hash'),
      SEEN: expression('needs.needed.outputs.seen'),
      RUN_ID: expression('github.run_id'),
    });
    expect(text).not.toContain('actions/cache/restore');
    expect(text).not.toMatch(/actions\/cache@/);
  });

  it('reads the markers with one script, in the decision and again before paying', () => {
    for (const id of ['decide', 'pay']) {
      expect(scriptOf(id), id).toContain(MARKER_SCRIPT);
      expect(scriptOf(id), id).not.toContain('actions/caches" -f key="ai-eval-ran-');
    }
  });

  it('reads the open state through the API and the event action and added label from the event', () => {
    expect(scriptOf('pr')).not.toContain('labels');
    expect(JSON.stringify([needed, paid])).not.toContain('pull_request.labels');
    expect(text).not.toContain('github.event.pull_request.state');
    expect(text).not.toContain('github.event.pull_request.merged');
    expect(byId('decide')?.env).toMatchObject({
      ACTION: expression('github.event.action'),
      ADDED_LABEL: expression('github.event.label.name'),
      DEPENDABOT: expression('steps.source.outputs.dependabot'),
      REF: expression('github.ref'),
    });
  });

  it('runs the eval with the gateway secret, and gives no other step and no other job a secret', () => {
    const eval_ = byId('eval');
    expect(eval_?.run).toBe('pnpm ask:eval');
    expect(eval_?.env).toEqual({
      AI_GATEWAY_API_KEY: expression('secrets.AI_GATEWAY_API_KEY_BUILD'),
    });
    expect(text).not.toContain('GITHUB_ENV');
    expect(eval_).not.toHaveProperty('continue-on-error');
    const others = allSteps.filter((step) => step !== eval_);
    expect(JSON.stringify(others)).not.toContain('secrets.');
    expect(text.match(/secrets\./g)).toHaveLength(1);
  });

  it('feeds the decision from every guard and the paid verdict from the check and the eval', () => {
    expect(byId('verdict')?.env).toEqual({
      SOURCE: expression('steps.source.outputs.continue'),
      LIVE: expression('steps.pr.outputs.continue'),
      LLM: expression('steps.llm.outputs.continue'),
      CONTENT: expression('steps.base.outputs.continue'),
      RUN: expression('steps.decide.outputs.run'),
    });
    expect(byId('paid-verdict')?.env).toEqual({
      PAY: expression('steps.pay.outputs.pay'),
      FOUND: expression('steps.pay.outputs.verdict'),
      EVAL: expression('steps.eval.outcome'),
    });
  });
});

describe.concurrent('ai-eval.yml skip paths', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const same = { HEAD_REPO: 'o/r', BASE_REPO: 'o/r', ACTOR: 'owner' };

  it('continues for a same-repository pull request a person opened', async () => {
    const result = await runStep('source', same);
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it('continues for a Dependabot pull request when a person triggered the event, whose run can read the secret', async () => {
    const result = await runStep('source', same);
    expect(byId('source')?.env).toEqual({
      HEAD_REPO: expression('github.event.pull_request.head.repo.full_name'),
      BASE_REPO: expression('github.repository'),
      ACTOR: expression('github.actor'),
    });
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'false' });
  });

  it('goes on to the marker decision, marked, when Dependabot triggered the event', async () => {
    const result = await runStep('source', { ...same, ACTOR: 'dependabot[bot]' });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'true' });
    expect(result.log).toMatch(/never pay/);
  });

  it('detects Dependabot by the actor only, never by the pull request author or a look-alike', async () => {
    expect(text).not.toMatch(/pull_request\.user|github\.event\.sender|github\.triggering_actor/);
    const actors = ['dependabot', 'dependabot[bot]x', 'Dependabot[bot]', 'owner'];
    const results = await Promise.all(
      actors.map((actor) => runStep('source', { ...same, ACTOR: actor })),
    );
    for (const [index, result] of results.entries()) {
      expect(result.outputs.dependabot, actors[index]).toBe('false');
    }
  });

  it.each([
    ['a fork', { HEAD_REPO: 'fork/r' }, /fork \(fork\/r\)/],
    ['a deleted fork', { HEAD_REPO: '' }, /fork \(deleted\)/],
  ])('skips %s with success and a logged reason', async (_name, change, reason) => {
    const result = await runStep('source', { ...same, ...change });
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('false');
    expect(result.log).toMatch(/AI Eval skipped/);
    expect(result.log).toMatch(reason);
  });

  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };
  const pull = (state: string, merged: boolean, labels: string[]) => ({
    pull: { state, merged, labels: labels.map((name) => ({ name })) },
  });

  it.each([[[]], [['bug']], [['bug', LABEL]]])(
    'reads the pull request live and continues when it is open, whatever its labels (%j)',
    async (labels) => {
      const result = await runStep('pr', prEnv, pull('open', false, labels));
      expect(result.status).toBe(0);
      expect(result.outputs.continue).toBe('true');
      expect(result.calls).toEqual([expect.stringMatching(/^api repos\/o\/r\/pulls\/7 --jq /)]);
    },
  );

  it.each([false, true])(
    'skips a closed pull request (merged %s) with success and a logged reason',
    async (merged) => {
      const result = await runStep('pr', prEnv, pull('closed', merged, [LABEL]));
      expect(result.status).toBe(0);
      expect(result.outputs.continue).toBe('false');
      expect(result.log).toMatch(/AI Eval skipped: pull request #7 is closed/);
    },
  );

  it('continues when the diff touches the LLM path and skips with a reason when it does not', async () => {
    expect((await runStep('llm', { AI_CHANGED: 'true' })).outputs.continue).toBe('true');
    const skipped = await runStep('llm', { AI_CHANGED: 'false' });
    expect(skipped.status).toBe(0);
    expect(skipped.outputs.continue).toBe('false');
    expect(skipped.log).toContain('does not touch the LLM path');
  });
});

describe.concurrent('ai-eval.yml fails closed on every read', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };

  it.each([
    ['the API call fails', { failPaths: ['/pulls/7'] }],
    ['the state is missing', { pull: { merged: false } }],
    ['the state is unknown', { pull: { state: 'draft', merged: false } }],
    ['merged is missing', { pull: { state: 'open' } }],
    ['an open pull request is merged', { pull: { state: 'open', merged: true } }],
    ['the body is not an object', { pull: 'oops' }],
    ['the answer has no merged field', { answer: 'open\n' }],
    ['the merged answer is unknown', { answer: 'open maybe\n' }],
    ['the answer has an extra field', { answer: 'open false extra\n' }],
    ['the answer is empty', { answer: '' }],
  ])('fails the pull request read when %s', async (_name, fixture) => {
    const result = await runStep('pr', prEnv, fixture as Fixture);
    expect(result.status).not.toBe(0);
    expect(result.outputs.continue).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe'])('fails when detect-changes gave no ai answer (%j)', async (answer) => {
    const result = await runStep('llm', { AI_CHANGED: answer });
    expect(result.status).toBe(1);
    expect(result.outputs.continue).toBeUndefined();
  });
});

describe.concurrent('ai-eval.yml decision on the markers', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const env = (action: string, label = '') => ({
    GH_TOKEN: 't',
    REPO: 'o/r',
    REF,
    ACTION: action,
    ADDED_LABEL: label,
    DEPENDABOT: 'false',
    CONTENT_HASH: HASH,
  });
  const ran = (run: string, at: string, hash = HASH, ref = REF): Cache => ({
    key: `ai-eval-ran-${hash}-${run}-1`,
    ref,
    created_at: at,
  });
  const pass = (run: string, at: string, hash = HASH, ref = REF): Cache => ({
    key: `ai-eval-pass-${hash}-${run}-1`,
    ref,
    created_at: at,
  });
  const T1 = '2026-12-01T10:00:00Z';
  const T2 = '2026-12-02T10:00:00Z';
  const T3 = '2026-12-03T10:00:00Z';
  const NON_LABEL_EVENTS: [string, string][] = [
    ['opened', ''],
    ['synchronize', ''],
    ['synchronize', LABEL],
    ['reopened', ''],
    ['edited', ''],
    ['labeled', 'bug'],
    ['labeled', 'ai-eval-extra'],
  ];
  const ALL_EVENTS: [string, string][] = [...NON_LABEL_EVENTS, ['labeled', LABEL]];

  it('runs when the ai-eval label is added and the content has no run yet', async () => {
    const result = await runStep('decide', env('labeled', LABEL), { caches: [] });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ run: 'true', seen: '' });
  });

  it('does not pay when a pull request opens, and pays on the label event that follows, once', async () => {
    const opened = await runStep('decide', env('opened', ''), { caches: [] });
    const labeled = await runStep('decide', env('labeled', LABEL), { caches: [] });
    const again = await runStep('decide', env('labeled', LABEL), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect([opened.outputs.run, labeled.outputs.run, again.outputs.run]).toEqual([
      'waiting',
      'true',
      'false',
    ]);
    expect([opened.status, labeled.status, again.status]).toEqual([0, 0, 0]);
    expect(again.log).toContain('passed');
  });

  it('runs when the ai-eval label is added after a failure, and names the run it saw', async () => {
    const result = await runStep('decide', env('labeled', LABEL), { caches: [ran('100', T1)] });
    expect(result.outputs).toEqual({ run: 'true', seen: `ai-eval-ran-${HASH}-100-1` });
  });

  it.each(NON_LABEL_EVENTS)(
    'waits on %s (label %j) without paying or failing when the hash has no run yet',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [
          ran('90', T1, OTHER_HASH),
          pass('90', T1, OTHER_HASH),
          ran('91', T1, HASH, 'refs/pull/8/merge'),
        ],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('waiting');
      expect(result.log).toContain(NEVER_MESSAGE);
    },
  );

  it.each(ALL_EVENTS)(
    'skips %s (label %j) with success when the last run passed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [ran('100', T1), pass('100', T2)],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('false');
      expect(result.log).toMatch(
        /AI Eval skipped: the last eval of LLM content a+ \(run 100-1\) passed/,
      );
    },
  );

  it.each(NON_LABEL_EVENTS)(
    'fails %s (label %j) without paying when the last run failed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBe('failed-before');
      expect(result.log).toContain(FAILED_MESSAGE);
    },
  );

  it('keeps the check red when a re-label run failed after an earlier pass of the same hash', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T3)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('passes when the newest run of the hash passed after an earlier failure', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('300', T3), ran('100', T1), pass('300', T3)],
    });
    expect(result.outputs.run).toBe('false');
  });

  it('picks the last run by creation time, so a re-run attempt of an older run counts as the newest', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [
        ran('200', T2),
        pass('200', T2),
        { ...ran('100', T3), key: `ai-eval-ran-${HASH}-100-2` },
      ],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('does not take a pass of another run of the same hash as the pass of the last run', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('200', T2), pass('100', T1)],
    });
    expect(result.status).toBe(1);
  });

  it.each([
    ['the marker listing fails', { failKeys: ['ai-eval-ran-'] }],
    ['the pass lookup fails', { caches: [ran('100', T1)], failKeys: ['ai-eval-pass-'] }],
    ['the listing has no cache array', { cachesBody: { total_count: 0 } }],
    ['the listing has no count', { cachesBody: { actions_caches: [] } }],
    [
      'the listing is longer than one page',
      { cachesBody: { total_count: 101, actions_caches: [ran('1', T1)] } },
    ],
    [
      'a marker key has an unexpected shape',
      { caches: [{ key: `ai-eval-ran-${HASH}-x`, ref: REF, created_at: T1 }] },
    ],
  ])('fails closed when %s', async (_name, fixture) => {
    const result = await runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each([
    ['an empty hash', { CONTENT_HASH: '' }],
    ['a short hash', { CONTENT_HASH: 'abc' }],
    ['a non-pull-request ref', { REF: 'refs/heads/main' }],
  ])('fails closed on %s, before any read or a forced run', async (_name, change) => {
    const result = await runStep('decide', { ...env('labeled', LABEL), ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.calls).toEqual([]);
  });

  it('lists only this pull request ref, by the ran prefix of this hash, on one full page', async () => {
    const result = await runStep('decide', env('synchronize'), { caches: [] });
    expect(result.calls).toEqual([
      expect.stringContaining(
        `api -X GET repos/o/r/actions/caches -f key=ai-eval-ran-${HASH}- -f ref=${REF} -F per_page=100 --jq`,
      ),
    ]);
  });
});

describe.concurrent('ai-eval.yml decision on a Dependabot-triggered event', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const env = (action: string, label = '') => ({
    GH_TOKEN: 't',
    REPO: 'o/r',
    REF,
    ACTION: action,
    ADDED_LABEL: label,
    DEPENDABOT: 'true',
    CONTENT_HASH: HASH,
  });
  const ran = (run: string, at: string): Cache => ({
    key: `ai-eval-ran-${HASH}-${run}-1`,
    ref: REF,
    created_at: at,
  });
  const pass = (run: string, at: string): Cache => ({
    key: `ai-eval-pass-${HASH}-${run}-1`,
    ref: REF,
    created_at: at,
  });
  const T1 = '2026-12-01T10:00:00Z';
  const T2 = '2026-12-02T10:00:00Z';
  const EVENTS: [string, string][] = [
    ['opened', ''],
    ['synchronize', ''],
    ['reopened', ''],
    ['edited', ''],
    ['labeled', 'bug'],
    ['labeled', LABEL],
  ];

  it.each(EVENTS)(
    'fails %s (label %j) when the last eval of the hash failed, so a rebase cannot turn it green',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBe('failed-before');
      expect(result.log).toContain(FAILED_MESSAGE);
    },
  );

  it('fails when the newest run of the hash failed after an older pass', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T2)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it.each(EVENTS)(
    'skips %s (label %j) with success when the last eval passed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [ran('100', T1), pass('100', T2)],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('false');
      expect(result.log).toMatch(
        /AI Eval skipped: the last eval of LLM content a+ \(run 100-1\) passed/,
      );
    },
  );

  it.each(EVENTS)(
    'fails %s (label %j) without paying when the hash has no run',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [] });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('waiting');
      expect(result.log).toContain(NEVER_MESSAGE);
    },
  );

  it('reads the markers even for the ai-eval label, and never forces a run', async () => {
    const result = await runStep('decide', env('labeled', LABEL), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect(result.outputs.run).toBe('false');
    expect(result.calls.length).toBeGreaterThan(0);
  });

  it.each([
    ['the marker listing fails', { failKeys: ['ai-eval-ran-'] }],
    ['the pass lookup fails', { caches: [ran('100', T1)], failKeys: ['ai-eval-pass-'] }],
    ['the token cannot list the caches', { failPaths: ['/actions/caches'] }],
    ['the listing has no cache array', { cachesBody: { total_count: 0 } }],
    [
      'the listing is longer than one page',
      { cachesBody: { total_count: 101, actions_caches: [ran('1', T1)] } },
    ],
  ])('fails closed when %s', async (_name, fixture) => {
    const result = await runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe', 'True'])(
    'fails closed on an unknown Dependabot answer (%j)',
    async (answer) => {
      const result = await runStep(
        'decide',
        { ...env('synchronize'), DEPENDABOT: answer },
        { caches: [] },
      );
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBeUndefined();
      expect(result.log).toContain('the Dependabot answer');
    },
  );

  it('never answers run=true, whatever the markers say', async () => {
    const cases = [[], [ran('1', T1)], [ran('1', T1), pass('1', T2)]].flatMap((caches) =>
      EVENTS.map(([action, label]) => ({ caches, action, label })),
    );
    const results = await Promise.all(
      cases.map(({ caches, action, label }) => runStep('decide', env(action, label), { caches })),
    );
    for (const [index, result] of results.entries()) {
      expect(result.outputs.run, `${cases[index]?.action} ${cases[index]?.label}`).not.toBe('true');
    }
  });
});

describe.concurrent('ai-eval.yml compares the LLM content with the merge base', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const PROMPT = 'features/ask/server/prompt.ts';
  const PROMPT_TEST = 'features/ask/server/prompt.test.ts';
  const RUNNER = 'evals/ask/runner.ts';
  const RUNNER_SOURCE = "import '@/features/ask/server/prompt';";
  const hashScript = join(process.cwd(), 'scripts', 'ci', 'ai-eval-hash.ts');

  const env = {
    NODE_ENV: 'test' as const,
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const inRepo = async (repo: string, script: string): Promise<string> => {
    const result = await runBash(script, repo, env);
    expect(result.status, result.output).toBe(0);
    return result.output.trim();
  };

  interface Branches {
    repo: string;
    base: string;
    head: string;
    hash: string;
  }

  async function build(change: Record<string, string>, runnerAtFork: boolean): Promise<Branches> {
    const repo = join(mkdtempSync(join(sharedDir, 'repo-')), 'repo');
    const commit =
      'git add . && git -c user.name=t -c user.email=t@example.com commit -qm "$RANDOM" && git rev-parse HEAD';
    mkdirSync(join(repo, 'features/ask/server'), { recursive: true });
    writeFileSync(join(repo, PROMPT), 'base prompt');
    writeFileSync(join(repo, PROMPT_TEST), 'base test');
    mkdirSync(join(repo, 'evals/ask'), { recursive: true });
    mkdirSync(join(repo, dirname(AI_EVAL_PROMPT_BASELINE)), { recursive: true });
    writeFileSync(join(repo, AI_EVAL_PROMPT_BASELINE), 'base baseline');
    if (runnerAtFork) writeFileSync(join(repo, RUNNER), RUNNER_SOURCE);
    const fork = await inRepo(repo, `git init -q -b main && ${commit}`);
    await inRepo(repo, 'git checkout -q -b topic');
    for (const [file, body] of Object.entries(change)) writeFileSync(join(repo, file), body);
    const head = await inRepo(repo, commit);
    const hashed = await inRepo(repo, `node "${hashScript}"`);
    await inRepo(repo, 'git checkout -q main');
    writeFileSync(join(repo, PROMPT), 'main moved on');
    const base = await inRepo(repo, commit);
    await inRepo(repo, 'git checkout -q topic');
    expect(fork).toMatch(/^[0-9a-f]{40}$/);
    return { repo, base, head, hash: hashed.slice(-HASH.length) };
  }

  const built = new Map<string, Promise<Branches>>();

  async function compare(
    change: Record<string, string>,
    broken: Record<string, string> = {},
    { runnerAtFork = true } = {},
  ): Promise<Result> {
    const branches = JSON.stringify([change, runnerAtFork]);
    const shared = built.get(branches) ?? build(change, runnerAtFork);
    built.set(branches, shared);
    const { repo: original, base, head, hash } = await shared;
    const dir = mkdtempSync(join(tmpdir(), 'ai-eval-base-'));
    const repo = join(dir, 'repo');
    const temp = join(dir, 'temp');
    const output = join(dir, 'gh_output');
    try {
      cpSync(original, repo, { recursive: true });
      mkdirSync(temp);
      const result = await runBash(scriptOf('base'), repo, {
        ...env,
        GITHUB_OUTPUT: output,
        GITHUB_WORKSPACE: process.cwd(),
        RUNNER_TEMP: temp,
        BASE_SHA: base,
        HEAD_SHA: head,
        CONTENT_HASH: hash,
        ...broken,
      });
      const written = existsSync(output) ? readFileSync(output, 'utf8').trim() : '';
      return {
        status: result.status ?? -1,
        log: result.output,
        outputs: written ? { continue: written.replace('continue=', '') } : {},
        calls: [],
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('passes a test-only edit without an eval, also after the base branch moved', async () => {
    const result = await compare({ [PROMPT_TEST]: 'new test' });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('false');
    expect(result.log).toMatch(/AI Eval skipped: LLM content [0-9a-f]{64} is the same/);
  });

  it('goes on to the markers when the prompt changed', async () => {
    const result = await compare({ [PROMPT]: 'new prompt' });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it('goes on to the markers when the merge base has no runner yet', async () => {
    const result = await compare({ [RUNNER]: RUNNER_SOURCE }, {}, { runnerAtFork: false });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it.each([
    ['the merge base is unknown', { BASE_SHA: '0'.repeat(40) }],
    ['the hash script does not run', { GITHUB_WORKSPACE: '/nonexistent' }],
  ])('fails closed when %s', async (_name, broken) => {
    const result = await compare({ [PROMPT_TEST]: 'new test' }, broken);
    expect(result.status).toBe(1);
    expect(result.outputs.continue).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml checks again before paying', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const env = (SEEN = '', RUN_ID = '500') => ({
    GH_TOKEN: 't',
    REPO: 'o/r',
    PR_NUMBER: '7',
    REF,
    CONTENT_HASH: HASH,
    SEEN,
    RUN_ID,
  });
  const key = (kind: 'ran' | 'pass', run: string, attempt = 1) =>
    `ai-eval-${kind}-${HASH}-${run}-${attempt}`;
  const marker = (kind: 'ran' | 'pass', run: string, at: string, attempt = 1): Cache => ({
    key: key(kind, run, attempt),
    ref: REF,
    created_at: at,
  });
  const open = { state: 'open', merged: false };
  const pay = (caches: Cache[], change = env()) => runStep('pay', change, { pull: open, caches });

  it('pays when nothing was evaluated since the decision', async () => {
    for (const [caches, seen] of [
      [[], ''],
      [[marker('ran', '100', '1')], key('ran', '100')],
    ] as const) {
      const result = await pay([...caches], env(seen));
      expect(result.status, result.log).toBe(0);
      expect(result.outputs).toEqual({ pay: 'true' });
    }
  });

  it.each(['', key('ran', '100')])(
    'pays nothing when a run passed since the decision saw %j',
    async (seen) => {
      const result = await pay(
        [marker('ran', '100', '1'), marker('ran', '200', '2'), marker('pass', '200', '3')],
        env(seen),
      );
      expect(result.status, result.log).toBe(0);
      expect(result.outputs).toEqual({ pay: 'false', verdict: 'passed-before' });
    },
  );

  it.each([
    ['there was no run yet', [marker('ran', '200', '2')], ''],
    [
      'an older run had failed',
      [marker('ran', '100', '1'), marker('ran', '200', '2')],
      key('ran', '100'),
    ],
  ])(
    'pays nothing when another run failed since the decision, where %s',
    async (_name, caches, seen) => {
      const result = await pay(caches, env(seen));
      expect(result.status, result.log).toBe(0);
      expect(result.outputs).toEqual({ pay: 'false', verdict: 'failed-before' });
      expect(result.log).toContain(FAILED_MESSAGE.replace('::error::', ''));
    },
  );

  it('pays again when only this run failed since, so re-running its failed jobs retries', async () => {
    const result = await pay([marker('ran', '500', '2')], env(''));
    expect(result.outputs).toEqual({ pay: 'true' });
  });

  it('does not take a run whose id only starts like this one as its own', async () => {
    const result = await pay([marker('ran', '5000', '2')], env(''));
    expect(result.outputs).toEqual({ pay: 'false', verdict: 'failed-before' });
  });

  it('pays when the marker the decision saw is gone', async () => {
    const result = await pay([], env(key('ran', '100')));
    expect(result.outputs).toEqual({ pay: 'true' });
  });

  it.each([true, false])(
    'pays nothing for a pull request closed while it waited (merged %s)',
    async (merged) => {
      const result = await runStep('pay', env(), { pull: { state: 'closed', merged } });
      expect(result.status, result.log).toBe(0);
      expect(result.outputs).toEqual({ pay: 'false', verdict: 'closed' });
    },
  );

  it.each([
    ['the pull request cannot be read', { failPaths: ['/pulls/7'] }, {}],
    ['the state is unknown', { pull: { state: 'draft', merged: false } }, {}],
    ['the marker listing fails', { pull: open, failKeys: ['ai-eval-ran-'] }, {}],
    [
      'the pass lookup fails',
      { pull: open, caches: [marker('ran', '100', '1')], failKeys: ['ai-eval-pass-'] },
      {},
    ],
    ['the hash did not arrive', { pull: open }, { CONTENT_HASH: '' }],
    ['the seen marker is malformed', { pull: open }, { SEEN: 'main' }],
    ['the run id is malformed', { pull: open }, { RUN_ID: '' }],
    ['the ref is not a pull request', { pull: open }, { REF: 'refs/heads/main' }],
  ])('fails closed and pays nothing when %s', async (_name, fixture, change) => {
    const result = await runStep('pay', { ...env(), ...change }, fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.pay).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml confirms the started marker before paying', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const KEY = `ai-eval-ran-${HASH}-500-1`;
  const env = { GH_TOKEN: 't', REPO: 'o/r', REF, STARTED_KEY: KEY };

  it('goes on when the marker is visible', async () => {
    const result = await runStep('started', env, { caches: [{ key: KEY, ref: REF }] });
    expect(result.status).toBe(0);
    expect(result.calls.filter((call) => call.startsWith('sleep'))).toEqual([]);
  });

  it('fails before the eval when the marker never shows up, after retrying', async () => {
    const result = await runStep('started', env, { caches: [{ key: `${KEY}0`, ref: REF }] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('fails closed before paying');
    expect(result.calls.filter((call) => call.startsWith('api'))).toHaveLength(5);
  });

  it('fails when the marker read fails', async () => {
    const result = await runStep('started', env, { failKeys: ['ai-eval-ran-'] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml decision verdict', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const all = { SOURCE: 'true', LIVE: 'true', LLM: 'true', CONTENT: 'true', RUN: 'true' };

  it.each([
    ['a fork skip', { SOURCE: 'false', LIVE: '', LLM: '', RUN: '' }, 'fork'],
    ['a closed pull request skip', { LIVE: 'false', LLM: '', RUN: '' }, 'closed'],
    ['a diff off the LLM path', { LLM: 'false', CONTENT: '', RUN: '' }, 'untouched'],
    ['LLM content equal to the merge base', { CONTENT: 'false', RUN: '' }, 'unchanged'],
    ['a last run that passed', { RUN: 'false' }, 'passed-before'],
    ['content waiting for its label', { RUN: 'waiting' }, 'waiting'],
    ['content the label asks to evaluate', {}, 'run'],
  ])('ends without a failure for %s and names the verdict', async (_name, change, verdict) => {
    const result = await runStep('verdict', { ...all, ...change });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.verdict).toBe(verdict);
  });

  it('reports failure for content whose last eval failed', async () => {
    const result = await runStep('verdict', { ...all, RUN: 'failed-before' });
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBe('failed-before');
  });

  it.each([
    ['a decision that failed', { RUN: '' }],
    ['a source step that gave no answer', { SOURCE: '' }],
    ['a pull request read that failed', { LIVE: '' }],
    ['a change detection that failed', { LLM: '' }],
    ['a merge base comparison that failed', { CONTENT: '', RUN: '' }],
    ['a guard with an unknown answer', { LIVE: 'yes' }],
  ])('fails closed with no verdict for %s', async (_name, change) => {
    const result = await runStep('verdict', { ...all, ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml paid verdict', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const paidRun = { PAY: 'true', FOUND: '', EVAL: 'success' };
  const notPaid = (FOUND: string) => ({ PAY: 'false', FOUND, EVAL: 'skipped' });

  it.each([
    ['an eval that passed', paidRun, 'passed'],
    ['a run that passed while it waited', notPaid('passed-before'), 'passed-before'],
    ['a pull request closed while it waited', notPaid('closed'), 'closed'],
  ])('ends without a failure for %s and names the verdict', async (_name, env, verdict) => {
    const result = await runStep('paid-verdict', env);
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.verdict).toBe(verdict);
  });

  it.each([
    ['an eval that failed', { ...paidRun, EVAL: 'failure' }, 'eval-failed'],
    ['an eval that was cancelled', { ...paidRun, EVAL: 'cancelled' }, 'eval-failed'],
    ['an eval that never ran', { ...paidRun, EVAL: 'skipped' }, 'eval-failed'],
    ['a run that failed while it waited', notPaid('failed-before'), 'failed-before'],
  ])('reports failure for %s and names the verdict', async (_name, env, verdict) => {
    const result = await runStep('paid-verdict', env);
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBe(verdict);
  });

  it.each([
    ['the check before paying failed', { PAY: '', FOUND: '', EVAL: 'skipped' }],
    ['the check gave no reason not to pay', notPaid('')],
    ['the check gave an unknown reason', notPaid('passed')],
  ])('fails closed with no verdict when %s', async (_name, env) => {
    const result = await runStep('paid-verdict', env);
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

const statusEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7', HEAD_SHA, RUN_URL };
const NOT_PAYING = ['untouched', 'unchanged', 'passed-before', 'waiting', 'closed'];
const ALL_DECISIONS = [...NOT_PAYING, 'run', 'fork', 'failed-before', '', 'passed', 'bogus'];
const PAID_VERDICTS = [
  'passed',
  'passed-before',
  'closed',
  'failed-before',
  'eval-failed',
  '',
  'untouched',
  'bogus',
];
const JOB_RESULTS = ['success', 'failure', 'cancelled', 'skipped', ''];
const ANOTHER =
  'Waiting: another open pull request to main has this commit. Close it, then re-run all jobs';

interface Jobs {
  DECIDE_RESULT: string;
  DECISION: string;
  PAID_RESULT: string;
  PAID: string;
}

const jobs = (
  DECIDE_RESULT: string,
  DECISION: string,
  PAID_RESULT = 'skipped',
  PAID = '',
): Jobs => ({ DECIDE_RESULT, DECISION, PAID_RESULT, PAID });
const paidJobs = (PAID_RESULT: string, PAID: string): Jobs =>
  jobs('success', 'run', PAID_RESULT, PAID);

const livePull = (state = 'open', base = 'main', sha = HEAD_SHA) => ({
  state,
  base: { ref: base },
  head: { sha },
});
const openPull = (number: number, sha = HEAD_SHA, repo = 'o/r') => ({
  number,
  head: { sha, repo: { full_name: repo } },
});
const live: Fixture = { pull: livePull(), open: [openPull(7)] };

const report = async (state: Jobs, fixture: Fixture = live): Promise<Record<string, string>> => {
  const result = await runStep('report', { ...statusEnv, ...state }, fixture);
  expect(result.status, result.log).toBe(0);
  expect(result.outputs.written).toBe('true');
  expect(result.posts).toHaveLength(1);
  return result.posts?.[0] ?? {};
};

const POSTED = 'post';
const ENDED = 'end';
const RECORDS_FD = 3;

const batchGh = (bin: string): string => `gh() {
  if [ "$2" = -X ]; then
    record="${POSTED}"$'\\t'"path=$4"; shift 4
    while [ $# -gt 0 ]; do [ "$1" != -f ] || record+=$'\\t'"$2"; shift; done
    printf '%s\\n' "$record" >&${RECORDS_FD}
    return
  fi
  path="$2"; [ "$path" != --paginate ] || path="$3"
  answer="$PWD/\${path//[^a-z0-9]/_}"
  [ -e "$answer" ] || "${bin}/gh" "$@" > "$answer" || return 1
  printf '%s\\n' "$(<"$answer")"
}
`;

async function reportEach(
  cases: readonly Record<string, string>[],
  fixture: Fixture,
): Promise<Record<string, string>[]> {
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-matrix-'));
  const fixtureFile = join(dir, 'fixture.json');
  const records = join(dir, 'records');
  try {
    writeFileSync(fixtureFile, JSON.stringify(fixture));
    const exports = (env: Record<string, string>): string =>
      Object.entries(env)
        .map(([name, value]) => `${name}='${value}'`)
        .join(' ');
    const runs = cases.map(
      (env) =>
        `(export ${exports(env)}; set -e; step) >> log 2>&1; echo "${ENDED} $?" >&${RECORDS_FD}`,
    );
    const script = [
      'set +e',
      batchGh(sharedBin),
      `sleep() { "${sharedBin}/sleep" "$@"; }`,
      `step() {\n${scriptOf('report')}\n}`,
      `exec ${RECORDS_FD}> records`,
      ...runs,
    ].join('\n');
    const result = await runBash(script, dir, {
      NODE_ENV: 'test',
      PATH: `${sharedBin}:${process.env.PATH ?? ''}`,
      GITHUB_OUTPUT: join(dir, 'gh_output'),
      STUB_CALLS: join(dir, 'calls'),
      STUB_FIXTURE: fixtureFile,
      GITHUB_WORKSPACE: process.cwd(),
    });
    expect(result.status, result.output).toBe(0);

    const posted: Record<string, string>[] = [];
    let pending: Record<string, string>[] = [];
    for (const line of readFileSync(records, 'utf8').split('\n').filter(Boolean)) {
      const [kind, ...fields] = line.split('\t');
      if (kind === POSTED) {
        pending.push(
          Object.fromEntries(
            fields.map((field) => [
              field.slice(0, field.indexOf('=')),
              field.slice(field.indexOf('=') + 1),
            ]),
          ),
        );
        continue;
      }
      const state = JSON.stringify(cases[posted.length]);
      expect(kind, `${state}\n${readFileSync(join(dir, 'log'), 'utf8').slice(-2000)}`).toBe(
        `${ENDED} 0`,
      );
      expect(pending, state).toHaveLength(1);
      posted.push(pending[0] ?? {});
      pending = [];
    }
    expect(posted).toHaveLength(cases.length);
    expect(readFileSync(join(dir, 'gh_output'), 'utf8').split('\n').filter(Boolean)).toEqual(
      cases.map(() => 'written=true'),
    );
    return posted;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const bothJobs = ['pending', 'report'] as const;
const passing = { ...statusEnv, ...paidJobs('success', 'passed') };

describe.concurrent('ai-eval.yml posts the AI Eval commit status', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('marks the head commit pending before anything is decided', async () => {
    const result = await runStep('pending', statusEnv, live);
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.written).toBe('true');
    expect(result.posts).toEqual([
      {
        path: `repos/o/r/statuses/${HEAD_SHA}`,
        state: 'pending',
        context: STATUS_CONTEXT,
        description: 'Checking this commit',
        target_url: RUN_URL,
      },
    ]);
  });

  it('says on the pull request how to run a waiting eval, as pending', async () => {
    expect(await report(jobs('success', 'waiting'))).toEqual({
      path: `repos/o/r/statuses/${HEAD_SHA}`,
      state: 'pending',
      context: STATUS_CONTEXT,
      description: 'Waiting: add the ai-eval label (remove it first if on) to run it, about US$1',
      target_url: RUN_URL,
    });
  });

  it('says a run is coming when the pull request opened with the label on, still pending', async () => {
    expect(byId('report')?.env?.LABELLED_AT_OPEN).toBe(
      expression(
        "github.event.action == 'opened' && contains(github.event.pull_request.labels.*.name, 'ai-eval')",
      ),
    );
    const posted = await Promise.all(
      ['true', 'false'].map((LABELLED_AT_OPEN) =>
        runStep('report', { ...statusEnv, ...jobs('success', 'waiting'), LABELLED_AT_OPEN }, live),
      ),
    );
    expect(
      posted.map((result) => [result.posts?.[0]?.state, result.posts?.[0]?.description]),
    ).toEqual([
      ['pending', 'Running: the ai-eval label was on at opening, so its paid run follows'],
      ['pending', 'Waiting: add the ai-eval label (remove it first if on) to run it, about US$1'],
    ]);
  });

  it('posts success only for a decision that needs no payment or a paid run that passed', async () => {
    const cases = [
      ...JOB_RESULTS.flatMap((decide) =>
        ALL_DECISIONS.flatMap((decision) =>
          JOB_RESULTS.map((result) => jobs(decide, decision, result, '')),
        ),
      ),
      ...JOB_RESULTS.flatMap((result) => PAID_VERDICTS.map((verdict) => paidJobs(result, verdict))),
      ...['untouched', 'waiting', 'failed-before', ''].flatMap((decision) =>
        JOB_RESULTS.map((result) => jobs('success', decision, result, 'passed')),
      ),
    ];
    const posted = await reportEach(
      cases.map((state) => ({ ...statusEnv, ...state })),
      live,
    );
    for (const [index, post] of posted.entries()) {
      const state = cases[index] as Jobs;
      const free =
        ['untouched', 'unchanged', 'passed-before'].includes(state.DECISION) &&
        state.PAID_RESULT === 'skipped';
      const paidFor =
        state.DECISION === 'run' &&
        state.PAID_RESULT === 'success' &&
        ['passed', 'passed-before'].includes(state.PAID);
      const passes = state.DECIDE_RESULT === 'success' && (free || paidFor);
      expect(post.state === 'success', `${JSON.stringify(state)} ${post.state}`).toBe(passes);
      expect(post.context).toBe(STATUS_CONTEXT);
      expect((post.description ?? '').length).toBeGreaterThan(0);
      expect((post.description ?? '').length).toBeLessThanOrEqual(STATUS_DESCRIPTION_LIMIT);
    }
  });

  it.each([
    ['the eval failed', paidJobs('failure', 'eval-failed'), /eval did not pass/],
    ['a run failed while it waited', paidJobs('failure', 'failed-before'), /ai-eval.*US\$1/],
    ['the last eval failed', jobs('failure', 'failed-before'), /last eval .* did not pass.*US\$1/],
    ['the decision broke', jobs('failure', ''), /step broke/],
    ['the decision was skipped', jobs('skipped', ''), /step broke/],
    ['the paid job broke', paidJobs('failure', ''), /step broke/],
    ['the paid job was skipped', paidJobs('skipped', ''), /paid run was skipped/],
    ['the paid job gave no result', paidJobs('', ''), /no verdict/],
    ['the paid job gave no verdict', paidJobs('success', ''), /no verdict/],
    ['the decision is unknown', jobs('success', 'bogus'), /no verdict/],
    ['the decision is missing', jobs('success', ''), /no verdict/],
    ['a paid job ran unasked', jobs('success', 'untouched', 'success', 'passed'), /no verdict/],
  ])('posts a failure when %s', async (_name, state, text) => {
    const post = await report(state);
    expect(post.state).toBe('failure');
    expect(post.description).toMatch(text);
  });

  it.each([
    ['the decision', jobs('cancelled', '')],
    ['the decision, verdict already named', jobs('cancelled', 'untouched')],
    ['the paid job', paidJobs('cancelled', '')],
    ['the paid job, pass already named', paidJobs('cancelled', 'passed')],
  ])('stays pending, never green, when %s is cancelled', async (_name, state) => {
    const post = await report(state);
    expect(post.state).toBe('pending');
    expect(post.description).toMatch(/Cancelled/);
  });

  it.each([jobs('success', 'closed'), paidJobs('success', 'closed')])(
    'stays pending when the pull request was closed during the check (%j)',
    async (state) => {
      const post = await report(state);
      expect([post.state, post.description]).toEqual([
        'pending',
        'Waiting: the pull request was closed during the check. Re-run all jobs.',
      ]);
    },
  );

  const elsewhere: [string, Fixture][] = [
    ['closed', { pull: livePull('closed') }],
    ['into another base', { pull: livePull('open', 'release') }],
    ['on another head by now', { pull: livePull('open', 'main', 'd'.repeat(40)) }],
  ];

  it.each(
    bothJobs.flatMap((id) => elsewhere.map(([name, fixture]) => [id, name, fixture] as const)),
  )('posts nothing from %s for a pull request %s', async (id, _name, fixture) => {
    const result = await runStep(id, passing, fixture);
    expect(result.status, result.log).toBe(0);
    expect(result.posts).toEqual([]);
    expect(result.outputs.written).toBe('true');
  });

  const unreadable: [string, Fixture][] = [
    ['the read fails', { failPaths: ['/pulls/7'] }],
    ['the state is unknown', { pull: livePull('draft') }],
    ['the head is missing', { pull: { state: 'open', base: { ref: 'main' } } }],
  ];

  it.each(unreadable)('posts pending before the decision when %s', async (_name, fixture) => {
    const result = await runStep('pending', statusEnv, fixture);
    expect(result.status, result.log).toBe(0);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
  });

  it.each(unreadable)('ends red and pending, never green, when %s', async (_name, fixture) => {
    const result = await runStep('report', passing, fixture);
    expect(result.status).toBe(1);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each([
    paidJobs('success', 'passed'),
    paidJobs('success', 'passed-before'),
    jobs('success', 'passed-before'),
  ])('stays waiting while another open pull request to main has the commit (%j)', async (state) => {
    const post = await report(state, { pull: livePull(), open: [openPull(7), openPull(8)] });
    expect([post.state, post.description]).toEqual(['pending', ANOTHER]);
  });

  it.each(['untouched', 'unchanged'])(
    'posts success on %s, which holds for every pull request from this commit to main',
    async (decision) => {
      const post = await report(jobs('success', decision), {
        pull: livePull(),
        open: [openPull(7), openPull(8)],
      });
      expect(post.state).toBe('success');
    },
  );

  it('does not count a pull request on another commit, or one from a fork, which passes anyway', async () => {
    const post = await report(paidJobs('success', 'passed'), {
      pull: livePull(),
      open: [openPull(7), openPull(8, 'd'.repeat(40)), openPull(9, HEAD_SHA, 'fork/r')],
    });
    expect(post.state).toBe('success');
  });

  it.each([
    ['the list cannot be read', { pull: livePull(), failPaths: ['per_page=100'] }],
    ['the list does not hold this pull request', { pull: livePull(), open: [openPull(8)] }],
  ])('ends red and pending when %s', async (_name, fixture) => {
    const result = await runStep('report', passing, fixture);
    expect(result.status).toBe(1);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
  });

  it.each(bothJobs)(
    'fails the %s step after three refused posts and reports nothing as written',
    async (id) => {
      const result = await runStep(id, passing, {
        ...live,
        failPaths: [`/statuses/${HEAD_SHA}`],
      });
      expect(result.status).toBe(1);
      expect(result.outputs.written).toBeUndefined();
      expect(result.posts).toEqual([]);
      expect(result.calls.filter((call) => call.includes('/statuses/'))).toHaveLength(3);
      expect(result.log).toContain('AI Eval fails closed');
    },
  );
});

describe.concurrent('ai-eval.yml keeps the status of a shared commit true', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  async function lastState(events: [string, Record<string, string>, Fixture][]): Promise<string> {
    let last = '';
    for (const [id, env, fixture] of events) {
      const result = await runStep(id, { ...statusEnv, ...env }, fixture);
      last = result.posts?.at(-1)?.state ?? last;
    }
    return last;
  }

  it('leaves a waiting pull request pending when a closed one with the same commit is labelled', async () => {
    const b: Fixture = { pull: livePull(), open: [openPull(7)] };
    expect(
      await lastState([
        ['pending', {}, b],
        ['report', { ...jobs('success', 'waiting') }, b],
        ['pending', {}, { pull: livePull('closed') }],
        ['report', { ...jobs('success', 'closed') }, { pull: livePull('closed') }],
      ]),
    ).toBe('pending');
  });

  it('leaves a waiting pull request pending when one into another base skips the same commit', async () => {
    const a: Fixture = { pull: livePull(), open: [openPull(7)] };
    const other: Fixture = { pull: livePull('open', 'release') };
    expect(
      await lastState([
        ['pending', {}, a],
        ['report', { ...jobs('success', 'waiting') }, a],
        ['pending', {}, other],
        ['report', { ...jobs('success', 'untouched') }, other],
      ]),
    ).toBe('pending');
  });
});

describe.concurrent('ai-eval.yml fails a check run named AI Eval where no status stands', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const same = {
    BASE_REF: 'main',
    HEAD_REPO: 'o/r',
    REPO: 'o/r',
    START_WRITTEN: '',
    RESULT_WRITTEN: '',
    DECIDE_RESULT: 'success',
    DECISION: 'untouched',
    PAID_RESULT: 'skipped',
  };
  const fork = { ...same, HEAD_REPO: 'fork/r', DECISION: 'fork' };

  it.each(['success', 'failure', 'cancelled'])(
    'fails, whatever the jobs did (%s), when neither status job could write',
    async (DECIDE_RESULT) => {
      const result = await runStep('guard', { ...same, DECIDE_RESULT });
      expect(result.status).toBe(1);
      expect(result.log).toContain('AI Eval fails closed');
      expect(result.calls).toEqual([]);
    },
  );

  it.each([
    ['the first status job wrote', { START_WRITTEN: 'true' }],
    ['the last status job wrote', { RESULT_WRITTEN: 'true' }],
    ['the pull request is not into main', { BASE_REF: 'release' }],
  ])('has nothing to fail when %s', async (_name, change) => {
    const result = await runStep('guard', { ...same, DECIDE_RESULT: 'failure', ...change });
    expect(result.status, result.log).toBe(0);
  });

  it.each(['fork/r', ''])('passes a fork (%j) that was skipped without paying', async (repo) => {
    const result = await runStep('guard', { ...fork, HEAD_REPO: repo });
    expect(result.status, result.log).toBe(0);
    expect(result.log).toContain('fork');
  });

  it.each([
    ['the decision failed', { DECIDE_RESULT: 'failure' }],
    ['the decision was cancelled', { DECIDE_RESULT: 'cancelled' }],
    ['the decision did not run', { DECIDE_RESULT: 'skipped' }],
    ['the decision gave no verdict', { DECISION: '' }],
    ['the decision did not see a fork', { DECISION: 'untouched' }],
    ['the decision asked to pay', { DECISION: 'run' }],
    ['the paid job ran', { PAID_RESULT: 'success' }],
    ['the paid job was cancelled', { PAID_RESULT: 'cancelled' }],
  ])('fails a fork when %s', async (_name, change) => {
    const result = await runStep('guard', { ...fork, ...change });
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
  });
});

interface Run {
  id: string;
  action?: string;
  label?: string;
  dependabot?: string;
  evalOutcome?: string;
}

interface Decided {
  red: boolean;
  verdict: string;
  seen: string;
}

interface Paid {
  result: string;
  verdict: string;
  paid: boolean;
}

describe.concurrent('ai-eval.yml from the markers to the status', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const ran: Cache = { key: `ai-eval-ran-${HASH}-100-1`, ref: REF, created_at: '1' };
  const pass: Cache = { key: `ai-eval-pass-${HASH}-100-1`, ref: REF, created_at: '1' };

  async function decide(run: Run, fixture: Fixture): Promise<Decided> {
    const { action = 'synchronize', label = '', dependabot = 'false' } = run;
    const step = await runStep(
      'decide',
      {
        GH_TOKEN: 't',
        REPO: 'o/r',
        REF,
        ACTION: action,
        ADDED_LABEL: label,
        DEPENDABOT: dependabot,
        CONTENT_HASH: HASH,
      },
      fixture,
    );
    const verdict = await runStep('verdict', {
      SOURCE: 'true',
      LIVE: 'true',
      LLM: 'true',
      CONTENT: 'true',
      RUN: step.outputs.run ?? '',
    });
    return {
      red: step.status !== 0 || verdict.status !== 0,
      verdict: verdict.outputs.verdict ?? '',
      seen: step.outputs.seen ?? '',
    };
  }

  async function payJob(run: Run, decided: Decided, markers: Cache[]): Promise<Paid> {
    if (decided.red || decided.verdict !== 'run') {
      return { result: 'skipped', verdict: '', paid: false };
    }
    const gate = await runStep(
      'pay',
      {
        GH_TOKEN: 't',
        REPO: 'o/r',
        PR_NUMBER: '7',
        REF,
        CONTENT_HASH: HASH,
        SEEN: decided.seen,
        RUN_ID: run.id,
      },
      { pull: { state: 'open', merged: false }, caches: [...markers] },
    );
    const paid = gate.outputs.pay === 'true';
    const outcome = paid ? (run.evalOutcome ?? 'success') : 'skipped';
    if (paid) {
      const at = String(markers.length + 2);
      markers.push({ key: `ai-eval-ran-${HASH}-${run.id}-1`, ref: REF, created_at: at });
      if (outcome === 'success') {
        markers.push({ key: `ai-eval-pass-${HASH}-${run.id}-1`, ref: REF, created_at: at });
      }
    }
    const verdict = await runStep('paid-verdict', {
      PAY: gate.outputs.pay ?? '',
      FOUND: gate.outputs.verdict ?? '',
      EVAL: outcome,
    });
    return {
      result: verdict.status === 0 ? 'success' : 'failure',
      verdict: verdict.outputs.verdict ?? '',
      paid,
    };
  }

  const status = async (decided: Decided, paid: Paid): Promise<string | undefined> =>
    (
      await report(
        jobs(decided.red ? 'failure' : 'success', decided.verdict, paid.result, paid.verdict),
      )
    ).state;

  it.each([
    ['content never evaluated', [], {}, 'pending', false],
    [
      'content never evaluated, on a Dependabot event',
      [],
      { dependabot: 'true' },
      'pending',
      false,
    ],
    ['another label added', [], { action: 'labeled', label: 'bug' }, 'pending', false],
    ['a last eval that failed', [ran], {}, 'failure', false],
    ['a last eval that passed', [ran, pass], {}, 'success', false],
    ['the label and a passing eval', [], { action: 'labeled', label: LABEL }, 'success', true],
    [
      'the label and a failing eval',
      [],
      { action: 'labeled', label: LABEL, evalOutcome: 'failure' },
      'failure',
      true,
    ],
    ['the label after a failure', [ran], { action: 'labeled', label: LABEL }, 'success', true],
    [
      'the label on a Dependabot event',
      [],
      { action: 'labeled', label: LABEL, dependabot: 'true' },
      'pending',
      false,
    ],
  ])('ends %s as expected', async (_name, caches, options, state, pays) => {
    const markers = [...caches];
    const run = { id: '500', ...options };
    const decided = await decide(run, { caches: [...markers] });
    const paid = await payJob(run, decided, markers);
    expect([await status(decided, paid), paid.paid]).toEqual([state, pays]);
  });

  it('ends a marker listing that fails red, without paying', async () => {
    const decided = await decide({ id: '500' }, { failKeys: ['ai-eval-ran-'] });
    const paid = await payJob({ id: '500' }, decided, []);
    expect([await status(decided, paid), paid.result]).toEqual(['failure', 'skipped']);
  });

  const labelled = (id: string, evalOutcome = 'success'): Run => ({
    id,
    action: 'labeled',
    label: LABEL,
    evalOutcome,
  });

  it.each([
    ['success', 'success', 'passed-before'],
    ['failure', 'failure', 'failed-before'],
  ])(
    'pays once when a second event decides before the first run pays (%s)',
    async (evalOutcome, state, found) => {
      const markers: Cache[] = [];
      const first = labelled('500', evalOutcome);
      const second = labelled('600');
      const decidedFirst = await decide(first, { caches: [...markers] });
      const decidedSecond = await decide(second, { caches: [...markers] });
      const paidFirst = await payJob(first, decidedFirst, markers);
      const paidSecond = await payJob(second, decidedSecond, markers);
      expect([paidFirst.paid, paidSecond.paid]).toEqual([true, false]);
      expect(paidSecond.verdict).toBe(found);
      expect(await status(decidedSecond, paidSecond)).toBe(state);
    },
  );

  it.each([
    ['success', 'success'],
    ['failure', 'failure'],
  ])('reports the finished run to an event that waited for it (%s)', async (evalOutcome, state) => {
    const markers: Cache[] = [];
    const first = labelled('500', evalOutcome);
    await payJob(first, await decide(first, { caches: [...markers] }), markers);
    const push = { id: '600' };
    const decided = await decide(push, { caches: [...markers] });
    const paid = await payJob(push, decided, markers);
    expect([await status(decided, paid), paid.paid]).toEqual([state, false]);
  });
});
