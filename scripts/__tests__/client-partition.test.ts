import { describe, expect, it } from 'vitest';
import { chunkClosure, chunkReferences, partitionClientChunks } from '../lib/client-partition';

const HOME_ROUTES = ['/', '/pt'];

const graph =
  (edges: Record<string, string[]>) =>
  (chunk: string): string[] =>
    edges[chunk] ?? [];

const path = (name: string) => `.next/static/chunks/${name}`;

const chunks = [
  { name: 'shared.js', bytes: 100 },
  { name: 'home-en.js', bytes: 200 },
  { name: 'home-pt.js', bytes: 300 },
  { name: 'island.js', bytes: 400 },
  { name: 'nested.js', bytes: 500 },
  { name: 'docs.js', bytes: 600 },
];

const routes = [
  { route: '/', firstLoadChunkPaths: [path('shared.js'), path('home-en.js')] },
  { route: '/pt', firstLoadChunkPaths: [path('shared.js'), path('home-pt.js')] },
  { route: '/links', firstLoadChunkPaths: [path('docs.js')] },
];

const referencesOf = graph({
  'home-en.js': ['island.js'],
  'island.js': ['nested.js', 'shared.js'],
  'docs.js': ['island.js'],
});

const partition = (overrides: Partial<Parameters<typeof partitionClientChunks>[0]> = {}) =>
  partitionClientChunks({ chunks, routes, homeRoutes: HOME_ROUTES, referencesOf, ...overrides });

const names = (group: readonly { name: string }[]) => group.map(({ name }) => name).sort();

const sum = (group: readonly { bytes: number }[]) =>
  group.reduce((total, { bytes }) => total + bytes, 0);

describe('partitionClientChunks', () => {
  it('splits the chunks into home first load, home on demand and outside home', () => {
    const { homeFirstLoad, homeOnDemand, outsideHome } = partition();
    expect(names(homeFirstLoad)).toEqual(['home-en.js', 'home-pt.js', 'shared.js']);
    expect(names(homeOnDemand)).toEqual(['island.js', 'nested.js']);
    expect(names(outsideHome)).toEqual(['docs.js']);
  });

  it('puts every chunk in one group, so the three groups add up to the total', () => {
    const { homeFirstLoad, homeOnDemand, outsideHome } = partition();
    expect(sum(homeFirstLoad) + sum(homeOnDemand) + sum(outsideHome)).toBe(sum(chunks));
  });

  it('seeds only from scripts, not from stylesheets the manifest lists', () => {
    const withCss = routes.map((row) => ({
      ...row,
      firstLoadChunkPaths: [...row.firstLoadChunkPaths, path('site.css')],
    }));
    expect(names(partition({ routes: withCss }).homeFirstLoad)).toEqual([
      'home-en.js',
      'home-pt.js',
      'shared.js',
    ]);
  });

  it('refuses a manifest with no routes', () => {
    expect(() => partition({ routes: [] })).toThrow(/no route "\/"/);
  });

  it('refuses a manifest without one of the home routes', () => {
    expect(() => partition({ routes: routes.filter(({ route }) => route !== '/pt') })).toThrow(
      /no route "\/pt"/,
    );
  });

  it('refuses a home route that lists no chunk', () => {
    const empty = routes.map((row) => (row.route === '/' ? { route: '/' } : row));
    expect(() => partition({ routes: empty })).toThrow(/route "\/" lists no client chunk/);
  });

  it('refuses a manifest chunk that is not on disk, on any route', () => {
    const stale = [...routes, { route: '/cv', firstLoadChunkPaths: [path('gone.js')] }];
    expect(() => partition({ routes: stale })).toThrow(/not on disk: .*gone\.js/);
  });
});

describe('chunkClosure', () => {
  it('ends when two chunks name each other', () => {
    const cycle = graph({ 'a.js': ['b.js'], 'b.js': ['a.js'] });
    expect([...chunkClosure(['a.js'], cycle)].sort()).toEqual(['a.js', 'b.js']);
  });
});

describe('chunkReferences', () => {
  it('reads the chunk names a built chunk asks for', () => {
    const built =
      '4525,e=>{e.v(t=>Promise.all(["static/chunks/0wu2mnmru66tc.js"].map(t=>e.l(t))).then(()=>t(1)))},' +
      '1732,e=>{e.v(t=>Promise.all(["static/immutable/chunks/1p-x_8a~mw.yo.js"].map(t=>e.l(t))))}';
    expect(chunkReferences(built)).toEqual(['0wu2mnmru66tc.js', '1p-x_8a~mw.yo.js']);
  });

  it('finds nothing in a chunk that asks for no other chunk', () => {
    expect(chunkReferences('e=>{e.s(["cn",()=>n])}')).toEqual([]);
  });
});
