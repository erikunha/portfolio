import { guardAmbientState } from './leak-guard';

// Mirrors `unstubEnvs: true` in vitest.config.ts.
guardAmbientState({ unstubEnvs: true });
