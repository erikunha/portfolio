import { describe, expect, it } from 'vitest';
import {
  buildRouteTable,
  type PrerenderManifest,
  renderRouteTableDoc,
  renderRouteTableText,
  stablePrerenderJson,
} from '../baseline/route-table';

const APP_PATHS = {
  '/(en)/page': '/',
  '/(en)/cv/page': '/cv',
  '/api/healthz/route': '/api/healthz',
  '/api/erik.json/route': '/api/erik.json',
  '/(en)/[...missing]/page': '/[...missing]',
  '/(pt)/links/page': '/links',
};

const PRERENDER: PrerenderManifest = {
  routes: {
    '/': {
      renderingMode: 'PARTIALLY_STATIC',
      initialRevalidateSeconds: 60,
      initialExpireSeconds: 3600,
    },
    '/cv': { renderingMode: 'PARTIALLY_STATIC', initialRevalidateSeconds: false },
    '/api/erik.json': { renderingMode: 'STATIC', initialRevalidateSeconds: false },
    '/links': {
      renderingMode: 'PARTIALLY_STATIC',
      initialRevalidateSeconds: 3600,
      initialExpireSeconds: 86400,
    },
  },
  dynamicRoutes: {
    '/[...missing]': { renderingMode: 'PARTIALLY_STATIC' },
  },
};

describe('buildRouteTable', () => {
  const rows = buildRouteTable(APP_PATHS, PRERENDER);
  const byRoute = (route: string) => rows.find((row) => row.route === route);

  it('marks a route absent from the prerender manifest as dynamic', () => {
    expect(byRoute('/api/healthz')).toMatchObject({ kind: 'route', render: 'dynamic' });
  });

  it('marks prerendered pages as partial and static route handlers as static', () => {
    expect(byRoute('/cv')).toMatchObject({ kind: 'page', render: 'partial' });
    expect(byRoute('/api/erik.json')).toMatchObject({ kind: 'route', render: 'static' });
  });

  it('reads a dynamic page from the dynamic routes of the manifest', () => {
    expect(byRoute('/[...missing]')).toMatchObject({ kind: 'page', render: 'partial' });
  });

  it('carries revalidate and expire seconds, and a dash when there are none', () => {
    expect(byRoute('/')).toMatchObject({ revalidate: '60', expire: '3600' });
    expect(byRoute('/links')).toMatchObject({ revalidate: '3600', expire: '86400' });
    expect(byRoute('/cv')).toMatchObject({ revalidate: '-', expire: '-' });
  });

  it('sorts rows by route', () => {
    const routes = rows.map((row) => row.route);
    expect(routes).toEqual([...routes].sort());
  });
});

describe('renderRouteTableText', () => {
  it('writes one tab separated line per route', () => {
    const text = renderRouteTableText(buildRouteTable(APP_PATHS, PRERENDER));
    expect(text.split('\n')).toContain('/\tpage\tpartial\t60\t3600');
    expect(text.split('\n')).toContain('/api/healthz\troute\tdynamic\t-\t-');
    expect(text.endsWith('\n')).toBe(true);
  });
});

describe('renderRouteTableDoc', () => {
  const doc = renderRouteTableDoc(buildRouteTable(APP_PATHS, PRERENDER));

  it('lists each route as a table row with its kind and render mode', () => {
    expect(doc).toContain('| `/` | page | partial | 60 or 86400 | 3600 or 604800 |');
    expect(doc).toContain('| `/api/healthz` | route | dynamic | - | - |');
  });

  const homeWithLife = (initialRevalidateSeconds: number, initialExpireSeconds: number) =>
    renderRouteTableDoc(
      buildRouteTable(APP_PATHS, {
        ...PRERENDER,
        routes: {
          ...PRERENDER.routes,
          '/': {
            renderingMode: 'PARTIALLY_STATIC',
            initialRevalidateSeconds,
            initialExpireSeconds,
          },
        },
      }),
    );

  it('is the same for a build with an empty metrics store and a build with data', () => {
    expect(homeWithLife(86400, 604800)).toBe(homeWithLife(60, 3600));
  });

  it.each([
    [60, 604800],
    [900, 3600],
  ])('shows any other lifetime of the home page as it is: %i and %i', (revalidate, expire) => {
    expect(homeWithLife(revalidate, expire)).toContain(
      `| \`/\` | page | partial | ${revalidate} | ${expire} |`,
    );
  });

  it('names the command that regenerates it and the number of routes', () => {
    expect(doc).toMatch(/^# Route table\n/);
    expect(doc).toContain('pnpm baseline:docs');
    expect(doc).toContain('Routes: 6');
  });

  it('is deterministic', () => {
    expect(renderRouteTableDoc(buildRouteTable(APP_PATHS, PRERENDER))).toBe(doc);
  });
});

describe('stablePrerenderJson', () => {
  const manifest = {
    version: 4,
    routes: {
      '/': { renderingMode: 'PARTIALLY_STATIC', htmlSize: 464314, dataRoute: '/index.rsc' },
    },
    dynamicRoutes: { '/[...missing]': { htmlSize: 22791, routeRegex: '^/(.+?)$' } },
    notFoundRoutes: [],
    preview: { previewModeId: 'random', previewModeSigningKey: 'random' },
  };

  it('drops the sizes and the preview keys, which change with every build', () => {
    const text = stablePrerenderJson(manifest);
    expect(text).not.toContain('htmlSize');
    expect(text).not.toContain('previewMode');
    expect(text).not.toContain('random');
  });

  it('keeps the routes, their render mode and their data routes', () => {
    const parsed = JSON.parse(stablePrerenderJson(manifest));
    expect(parsed.routes['/']).toEqual({
      renderingMode: 'PARTIALLY_STATIC',
      dataRoute: '/index.rsc',
    });
    expect(parsed.dynamicRoutes['/[...missing]']).toEqual({ routeRegex: '^/(.+?)$' });
  });

  it('is the same text for two builds that differ only in sizes', () => {
    const rebuilt = JSON.parse(JSON.stringify(manifest));
    rebuilt.routes['/'].htmlSize = 1;
    expect(stablePrerenderJson(rebuilt)).toBe(stablePrerenderJson(manifest));
  });
});
