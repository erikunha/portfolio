import { vi } from 'vitest';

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
