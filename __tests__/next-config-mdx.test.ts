import { isAbsolute } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { localPlugin } from '@/lib/mdx/local-plugins';

function remarkPluginsIn(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === 'remarkPlugins' && Array.isArray(child) ? child : remarkPluginsIn(child),
  );
}

describe('next.config MDX plugins', () => {
  it('passes the source revision of every local plugin to the loader', async () => {
    vi.stubEnv('TURBOPACK', '1');
    const { default: nextConfig } = await import('@/next.config');
    const plugins = remarkPluginsIn(nextConfig.turbopack?.rules);
    const paths = plugins
      .map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin))
      .filter((path): path is string => typeof path === 'string' && isAbsolute(path));
    expect(paths.length, 'the config names no local plugin').toBeGreaterThan(0);
    expect(
      plugins,
      'Turbopack keeps a cached page when only a plugin file changed; wrap the path in localPlugin()',
    ).toEqual(paths.map(localPlugin));
  });
});
