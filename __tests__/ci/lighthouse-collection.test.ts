import { describe, expect, it } from 'vitest';
import desktop from '../../lighthouserc.json';
import mobile from '../../lighthouserc.mobile.json';
import { lighthouseConfig } from '../../scripts/ci/ci-full-stages';

const EXPECTED_URLS_PER_PROFILE = 26;
const EXPECTED_RUNS_PER_URL = 2;
const EXPECTED_COLLECTIONS_PER_PROFILE = EXPECTED_URLS_PER_PROFILE * EXPECTED_RUNS_PER_URL;
const EXPECTED_COLLECTIONS = 2 * EXPECTED_COLLECTIONS_PER_PROFILE;
const LOCAL_ORIGIN = 'http://localhost:3000';
const MIRROR_PORT = 4321;
const MIRROR_ORIGIN = `http://localhost:${MIRROR_PORT}`;
const MIRROR_OUTPUT = '/tmp/lighthouse-mirror';

interface Profile {
  name: string;
  config: typeof desktop;
}

const profiles: Profile[] = [
  { name: 'desktop', config: desktop },
  { name: 'mobile', config: mobile as unknown as typeof desktop },
];

const pairs = (config: typeof desktop): string[] =>
  config.ci.collect.url.flatMap((url) =>
    Array.from({ length: config.ci.collect.numberOfRuns }, (_, run) => `${url}#${run + 1}`),
  );

describe.each(profiles)('the $name Lighthouse collection', ({ config }) => {
  it('collects every URL the same number of times, with no URL listed twice', () => {
    const urls = config.ci.collect.url;
    expect(urls).toHaveLength(EXPECTED_URLS_PER_PROFILE);
    expect(new Set(urls).size).toBe(urls.length);
    expect(config.ci.collect.numberOfRuns).toBe(EXPECTED_RUNS_PER_URL);
    expect(pairs(config)).toHaveLength(EXPECTED_COLLECTIONS_PER_PROFILE);
  });

  it('serves every URL from the one local origin the mirror rewrites', () => {
    expect(config.ci.collect.url.filter((url) => !url.startsWith(LOCAL_ORIGIN))).toEqual([]);
  });

  it('keeps one pair per URL and repetition after the mirror rewrites the origin', () => {
    const derived = lighthouseConfig(config, MIRROR_PORT, MIRROR_OUTPUT);
    expect(derived.ci.collect.url).toHaveLength(EXPECTED_URLS_PER_PROFILE);
    expect(derived.ci.collect.url.filter((url) => !url.startsWith(MIRROR_ORIGIN))).toEqual([]);
    expect(derived.ci.collect.numberOfRuns).toBe(EXPECTED_RUNS_PER_URL);
    expect(derived.ci.upload).toEqual({ target: 'filesystem', outputDir: MIRROR_OUTPUT });
  });
});

describe('the two Lighthouse profiles together', () => {
  it('collect the same URL set, so no route is audited for one device only', () => {
    expect([...mobile.ci.collect.url].sort()).toEqual([...desktop.ci.collect.url].sort());
  });

  it('add up to the configured collections of one pull request', () => {
    const total = profiles.reduce((sum, { config }) => sum + pairs(config).length, 0);
    expect(total).toBe(EXPECTED_COLLECTIONS);
  });

  it('assert a design-system route and the product routes alike', () => {
    const paths = new Set(desktop.ci.collect.url.map((url) => new URL(url).pathname));
    expect(paths.has('/design-system/primitives/window-chrome')).toBe(true);
    expect(paths.has('/links/en')).toBe(true);
    expect(paths.has('/')).toBe(true);
  });
});
