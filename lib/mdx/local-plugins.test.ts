import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { localPlugin } from './local-plugins';

function pluginFile(source: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'mdx-plugin-')), 'plugin.mjs');
  writeFileSync(path, source);
  return path;
}

describe('localPlugin', () => {
  it('gives the loader other options when the plugin source changes, so a cached page is built again', () => {
    const path = pluginFile('export default () => {};');
    const [, before] = localPlugin(path);
    writeFileSync(path, 'export default () => () => {};');
    const [, after] = localPlugin(path);
    expect(after.revision).not.toBe(before.revision);
  });

  it('gives the same options for the same source, so an unchanged page stays cached', () => {
    const path = pluginFile('export default () => {};');
    expect(localPlugin(path)).toEqual(localPlugin(path));
  });

  it('names the plugin by its path', () => {
    const path = pluginFile('export default () => {};');
    expect(localPlugin(path)[0]).toBe(path);
  });
});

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
