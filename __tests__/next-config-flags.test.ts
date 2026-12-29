import { describe, expect, it } from 'vitest';

import nextConfig from '@/next.config';

const PROCESS_POLYFILL = 'next/dist/build/polyfills/process';

const RECORDED_FLAGS = {
  cacheComponents: true,
  partialPrefetching: false,
  experimental: {
    agentFeedback: false,
    turbopackMinifyBeforeChunking: false,
    turbopackChunking: { minChunkSize: 32_000 },
    turbopackCjsTreeShaking: true,
    turbopackCrossModuleConstants: true,
  },
  trailingSlash: false,
  poweredByHeader: false,
};

describe('next.config flags', () => {
  it('sets exactly the recorded behavior flags', () => {
    const flags = {
      cacheComponents: nextConfig.cacheComponents,
      partialPrefetching: nextConfig.partialPrefetching,
      experimental: nextConfig.experimental,
      trailingSlash: nextConfig.trailingSlash,
      poweredByHeader: nextConfig.poweredByHeader,
    };
    expect(flags).toEqual(RECORDED_FLAGS);
  });

  it('keeps the chunker that sizes chunks by unminified code, which holds the client chunks under the bundle-check cap', () => {
    expect(
      nextConfig.experimental?.turbopackMinifyBeforeChunking,
      'Next 16.5 turned minify-before-chunking on by default: the client chunks measured 225,375 B against the 225,280 B cap on 16.5.0 and 223,649 B with the flag off (DECISIONS.md 2026-12-13)',
    ).toBe(false);
  });

  it('puts the process shim in place of the Node process polyfill', async () => {
    await expect(import(PROCESS_POLYFILL)).resolves.toHaveProperty('default.env');
    expect(nextConfig.turbopack?.resolveAlias).toEqual({
      [PROCESS_POLYFILL]: { browser: './lib/dom/process-shim.cjs' },
    });
  });

  it('does not enable typed routes', () => {
    expect(nextConfig).not.toHaveProperty('typedRoutes');
  });
});
