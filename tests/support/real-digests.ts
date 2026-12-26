import { vi } from 'vitest';

const CLOCK_STEP_MS = 100;
const TICKS_PER_STEP = 5;
const realSetTimeout = globalThis.setTimeout;
const realDigest = crypto.subtle.digest.bind(crypto.subtle);

export interface RealDigests {
  settled(): Promise<void>;
}

export function trackRealDigests(delayMs = 0): RealDigests {
  const pending = new Set<Promise<ArrayBuffer>>();
  vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
    const work = new Promise<void>((resolve) => {
      if (delayMs === 0) resolve();
      else realSetTimeout(resolve, delayMs);
    }).then(() => realDigest(algorithm, data));
    pending.add(work);
    const forget = () => pending.delete(work);
    work.then(forget, forget);
    return work;
  });
  return {
    async settled() {
      while (pending.size > 0) await Promise.allSettled(pending);
    },
  };
}

export async function realTicks(digests: RealDigests) {
  for (let tick = 0; tick < TICKS_PER_STEP; tick += 1) {
    await digests.settled();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

export async function answerOnFakeClock(
  pending: Promise<Response>,
  digests: RealDigests,
  givesUpAt: number,
): Promise<Response | undefined> {
  let response: Response | undefined;
  void pending.then((value) => {
    response = value;
  });
  await realTicks(digests);
  while (response === undefined && Date.now() < givesUpAt) {
    await vi.advanceTimersByTimeAsync(CLOCK_STEP_MS);
    await realTicks(digests);
  }
  return response;
}
