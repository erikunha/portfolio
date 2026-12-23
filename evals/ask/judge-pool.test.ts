import { describe, expect, it } from 'vitest';
import { createJudgePool, JUDGE_CONCURRENCY } from '@/evals/ask/judge-pool';

const TASKS = 10;

function heldTasks() {
  let running = 0;
  let most = 0;
  const started: number[] = [];
  const finish: Array<() => void> = [];
  const task = (id: number) => async () => {
    started.push(id);
    running += 1;
    most = Math.max(most, running);
    await new Promise<void>((resolve) => {
      finish[id] = resolve;
    });
    running -= 1;
    return id;
  };
  return { task, started, finish, most: () => most };
}

const MICROTASK_TURNS = 20;

async function settle(): Promise<void> {
  for (let turn = 0; turn < MICROTASK_TURNS; turn++) await Promise.resolve();
}

describe('createJudgePool', () => {
  it('runs the first task alone, then up to the limit at once, in the order given', async () => {
    const { task, started, finish, most } = heldTasks();
    const pool = createJudgePool();
    const results = Array.from({ length: TASKS }, (_, id) => pool(task(id)));
    await settle();
    expect(started).toEqual([0]);

    finish[0]?.();
    await settle();
    expect(started).toEqual([0, 1, 2, 3, 4]);

    for (let id = JUDGE_CONCURRENCY; id > 0; id--) {
      finish[id]?.();
      await settle();
    }
    for (let id = JUDGE_CONCURRENCY + 1; id < TASKS; id++) {
      finish[id]?.();
      await settle();
    }
    expect(await Promise.all(results)).toEqual(Array.from({ length: TASKS }, (_, id) => id));
    expect(most()).toBe(JUDGE_CONCURRENCY);
  });

  it('gives a failed task to its caller and goes on with the next one', async () => {
    const pool = createJudgePool();
    const failed = pool(async () => {
      throw new Error('judge down');
    });
    const next = pool(async () => 'graded');
    await expect(failed).rejects.toThrow('judge down');
    expect(await next).toBe('graded');
  });
});
