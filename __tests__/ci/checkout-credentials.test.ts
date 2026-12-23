import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  uses?: string;
  with?: Record<string, unknown>;
}

interface Workflow {
  jobs: Record<string, { steps?: Step[] }>;
}

const WORKFLOW_DIR = path.join(process.cwd(), '.github/workflows');
const WORKFLOW_FILE = /\.ya?ml$/;
const CHECKOUT_ACTION = 'actions/checkout@';
const STORED_TOKEN_EXCEPTIONS: ReadonlyMap<string, string> = new Map();

const checkouts = readdirSync(WORKFLOW_DIR)
  .filter((file) => WORKFLOW_FILE.test(file))
  .flatMap((file) => {
    const workflow = parse(readFileSync(path.join(WORKFLOW_DIR, file), 'utf8')) as Workflow;
    return Object.entries(workflow.jobs).flatMap(([job, { steps = [] }]) =>
      steps
        .filter((step) => step.uses?.startsWith(CHECKOUT_ACTION))
        .map((step) => ({ id: `${file}:${job}`, persist: step.with?.['persist-credentials'] })),
    );
  });

const keepingTheToken = checkouts.filter(({ persist }) => persist !== false).map(({ id }) => id);

describe('the checkout steps of the workflows', () => {
  it('leave no token in the git config, unless the job is a named exception', () => {
    expect(checkouts.length).toBeGreaterThan(0);
    expect(keepingTheToken.filter((id) => !STORED_TOKEN_EXCEPTIONS.has(id))).toEqual([]);
  });

  it('name no exception that no longer keeps its token', () => {
    const stale = [...STORED_TOKEN_EXCEPTIONS.keys()].filter((id) => !keepingTheToken.includes(id));
    expect(stale).toEqual([]);
  });
});
