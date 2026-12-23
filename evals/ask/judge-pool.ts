export const JUDGE_CONCURRENCY = 4;

export type JudgePool = <T>(task: () => Promise<T>) => Promise<T>;

export function createJudgePool(): JudgePool {
  const waiting: Array<() => void> = [];
  let running = 0;
  let limit = 1;

  const startNext = (): void => {
    while (running < limit) {
      const start = waiting.shift();
      if (start === undefined) return;
      running += 1;
      start();
    }
  };

  return async (task) => {
    const turn = new Promise<void>((resolve) => waiting.push(resolve));
    startNext();
    await turn;
    try {
      return await task();
    } finally {
      running -= 1;
      limit = JUDGE_CONCURRENCY;
      startNext();
    }
  };
}
