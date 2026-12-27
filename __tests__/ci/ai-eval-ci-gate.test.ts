import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the artifact under test IS the workflow file; which jobs ci-gate waits on and which token scope it holds are properties of its YAML and have no runtime surface in this repository.
interface Job {
  if?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  steps?: { run?: string; uses?: string }[];
}

interface Workflow {
  on?: Record<string, { types?: string[] } | null>;
  jobs: Record<string, Job>;
}

const ciText = readFileSync(join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8');
const ci = parse(ciText) as Workflow;
const ciGate = ci.jobs['ci-gate'];

describe('ci.yml holds no ai-eval logic: the AI Eval required check stands on its own', () => {
  it('has no ai-eval job and ci-gate does not wait for one', () => {
    expect(Object.keys(ci.jobs)).not.toContain('ai-eval');
    expect([ciGate?.needs].flat()).not.toContain('ai-eval');
  });

  it('keeps ci-gate to its single fan-in step on its default token', () => {
    expect(ciGate?.if).toBe('always()');
    expect(ciGate?.steps).toHaveLength(1);
    expect(ciGate).not.toHaveProperty('permissions');
  });

  it('reads no label, no eval marker and no eval hash, and re-runs nothing', () => {
    expect(ciText).not.toMatch(/ai-eval-pass|ai-eval-ran|ai-eval-hash|ask:eval|gh run rerun/);
    expect(ciText).not.toMatch(/actions:\s*write/);
    expect(JSON.stringify(ciGate)).not.toMatch(/labels|pull-requests|gh api/);
  });

  it('leaves the waiting AI Eval status unread: no other workflow reacts to it or names it', () => {
    const directory = join(process.cwd(), '.github', 'workflows');
    const others = readdirSync(directory).filter((file) => file !== 'ai-eval.yml');
    expect(others).toContain('ci.yml');
    for (const file of others) {
      const source = readFileSync(join(directory, file), 'utf8');
      expect(Object.keys((parse(source) as Workflow).on ?? {}), file).not.toContain('status');
      expect(source, file).not.toContain('AI Eval');
    }
  });

  it('does not run on labeled, so adding the label does not rerun the whole CI', () => {
    expect(ci.on?.pull_request?.types).toBeUndefined();
  });
});
