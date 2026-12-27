export const DEADLINE_PASSED = Symbol('deadline-passed');

export async function withinMs<T>(
  pending: Promise<T>,
  ms: number,
): Promise<T | typeof DEADLINE_PASSED> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<typeof DEADLINE_PASSED>((resolve) => {
        timer = setTimeout(() => resolve(DEADLINE_PASSED), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
