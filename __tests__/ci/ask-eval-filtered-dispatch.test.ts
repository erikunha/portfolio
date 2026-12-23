import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Step = { id?: string; if?: string; run?: string; env?: Record<string, string> };

// behavioral-test-allow: the workflow file is the artifact under test; a dispatch input has no runtime surface in this repository.
const workflow = parse(readFileSync('.github/workflows/ask-eval.yml', 'utf8'));
const expression = (name: string): string => `$${`{{ ${name} }}`}`;
const steps = workflow.jobs['ask-eval'].steps as Step[];

describe('a dispatched ask eval limited to some ids', () => {
  it('runs only the named ids, through the environment and without the Redis credentials', () => {
    const step = steps.find((candidate) => candidate.id === 'filtered');
    expect(step?.if).toBe("inputs.only != ''");
    expect(step?.run).toBe('pnpm ask:eval --only "$ONLY" --judge-repeats "$JUDGE_REPEATS"');
    expect(step?.env).toEqual({
      AI_GATEWAY_API_KEY: expression('secrets.AI_GATEWAY_API_KEY_BUILD'),
      ONLY: expression('inputs.only'),
      JUDGE_REPEATS: expression('inputs.judge_repeats'),
    });
  });

  it('replaces the full run', () => {
    expect(steps.find((candidate) => candidate.id === 'eval')?.if).toBe("inputs.only == ''");
  });
});
