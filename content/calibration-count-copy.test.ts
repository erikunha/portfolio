import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';

const COPY_FILES = ['content/projects.ts', 'content/shell-commands.ts'];
const COUNT_CLAIM = /(\d+) (?:human-labelled cases|casos rotulados por humano)/g;

function statedCounts(): { file: string; count: number }[] {
  return COPY_FILES.flatMap((file) => {
    const text = readFileSync(join(process.cwd(), file), 'utf8');
    return [...text.matchAll(COUNT_CLAIM)].map((m) => ({ file, count: Number(m[1]) }));
  });
}

describe('calibration case count in public copy', () => {
  it('finds the claims it guards', () => {
    expect(statedCounts().length).toBeGreaterThanOrEqual(3);
  });

  it('states the real number of human-labelled calibration cases', () => {
    for (const claim of statedCounts()) {
      expect(claim, claim.file).toEqual({ file: claim.file, count: ASK_EVAL_CALIBRATION.length });
    }
  });
});
