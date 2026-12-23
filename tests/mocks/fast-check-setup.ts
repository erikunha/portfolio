import fc from 'fast-check';

const DEFAULT_SEED = 4242;
const RUNS_PER_PROPERTY = 100;
const seed = Number(process.env.FAST_CHECK_SEED ?? DEFAULT_SEED);

if (!Number.isSafeInteger(seed)) throw new Error('FAST_CHECK_SEED must be an integer');

fc.configureGlobal({ seed, numRuns: RUNS_PER_PROPERTY });
