import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverRoutes,
  type Ledger,
  ledgerDrift,
  refreshLedger,
  routeHashes,
  trackedFiles,
} from '../lib/sitemap-lastmod';

let root: string;

function write(path: string, text: string): void {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lastmod-'));
  write('content/copy.ts', "export const copy = 'one';\n");
  write('content/other.ts', "export const other = 'one';\n");
  write(
    'components/View.tsx',
    "import { copy } from '@/content/copy';\nexport const View = copy;\n",
  );
  write('app/(en)/page.tsx', "import { View } from '@/components/View';\nexport default View;\n");
  write(
    'app/(en)/cv/page.tsx',
    "import { other } from '@/content/other';\nexport default other;\n",
  );
  write(
    'app/(pt)/pt/page.tsx',
    "import { View } from '@/components/View';\nexport default View;\n",
  );
  write('app/(en)/docs/page.mdx', '# Docs\n');
  write('app/(en)/[...missing]/page.tsx', 'export default null;\n');
  write('app/api/ask/route.ts', 'export const POST = null;\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('discoverRoutes', () => {
  it('maps each page file to its URL path with route groups removed', () => {
    expect(discoverRoutes(root)).toEqual({
      '/': 'app/(en)/page.tsx',
      '/cv': 'app/(en)/cv/page.tsx',
      '/docs': 'app/(en)/docs/page.mdx',
      '/pt': 'app/(pt)/pt/page.tsx',
    });
  });
});

describe('trackedFiles', () => {
  it('follows imports and keeps the entry plus the content files it reaches', () => {
    expect(trackedFiles('app/(en)/page.tsx', root)).toEqual([
      'app/(en)/page.tsx',
      'content/copy.ts',
    ]);
  });

  it('tracks an mdx page by its own file', () => {
    expect(trackedFiles('app/(en)/docs/page.mdx', root)).toEqual(['app/(en)/docs/page.mdx']);
  });
});

describe('routeHashes', () => {
  it('changes a route hash when a content file it renders changes', () => {
    const before = routeHashes(root);
    write('content/copy.ts', "export const copy = 'two';\n");
    const after = routeHashes(root);
    expect(after['/']).not.toBe(before['/']);
    expect(after['/pt']).not.toBe(before['/pt']);
  });

  it('leaves the other routes alone', () => {
    const before = routeHashes(root);
    write('content/copy.ts', "export const copy = 'two';\n");
    const after = routeHashes(root);
    expect(after['/cv']).toBe(before['/cv']);
    expect(after['/docs']).toBe(before['/docs']);
  });

  it('ignores a markup change in a component outside content', () => {
    const before = routeHashes(root);
    write(
      'components/View.tsx',
      "import { copy } from '@/content/copy';\nexport const View = copy + 1;\n",
    );
    expect(routeHashes(root)).toEqual(before);
  });

  it('is the same on a second run over the same files', () => {
    expect(routeHashes(root)).toEqual(routeHashes(root));
  });
});

describe('refreshLedger', () => {
  const hashes = { '/': 'aaa', '/cv': 'bbb' };

  it('dates a new route with the given day', () => {
    expect(refreshLedger({}, hashes, '2026-12-12')).toEqual({
      '/': { hash: 'aaa', lastModified: '2026-12-12' },
      '/cv': { hash: 'bbb', lastModified: '2026-12-12' },
    });
  });

  it('keeps the old day while the hash is unchanged', () => {
    const previous: Ledger = {
      '/': { hash: 'aaa', lastModified: '2026-01-01' },
      '/cv': { hash: 'bbb', lastModified: '2026-02-02' },
    };
    expect(refreshLedger(previous, hashes, '2026-12-12')).toEqual(previous);
  });

  it('moves only the day of the route whose hash changed', () => {
    const previous: Ledger = {
      '/': { hash: 'old', lastModified: '2026-01-01' },
      '/cv': { hash: 'bbb', lastModified: '2026-02-02' },
    };
    expect(refreshLedger(previous, hashes, '2026-12-12')).toEqual({
      '/': { hash: 'aaa', lastModified: '2026-12-12' },
      '/cv': { hash: 'bbb', lastModified: '2026-02-02' },
    });
  });

  it('drops a route that no longer exists', () => {
    const previous: Ledger = { '/gone': { hash: 'x', lastModified: '2026-01-01' } };
    expect(Object.keys(refreshLedger(previous, hashes, '2026-12-12'))).toEqual(['/', '/cv']);
  });
});

describe('ledgerDrift', () => {
  const ledger: Ledger = {
    '/': { hash: 'aaa', lastModified: '2026-01-01' },
    '/cv': { hash: 'bbb', lastModified: '2026-01-01' },
  };

  it('reports nothing when every hash matches', () => {
    expect(ledgerDrift(ledger, { '/': 'aaa', '/cv': 'bbb' })).toEqual([]);
  });

  it('reports a route whose files changed, a new route and a removed route', () => {
    expect(ledgerDrift(ledger, { '/': 'zzz', '/new': 'ccc' })).toEqual(['/', '/cv', '/new']);
  });
});
