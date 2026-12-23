import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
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

  it('gives the loader other options when a file beside the plugin changes', () => {
    const path = pluginFile("export { default } from './helper.mjs';");
    const helper = join(dirname(path), 'helper.mjs');
    writeFileSync(helper, 'export default () => {};');
    const [, before] = localPlugin(path);
    writeFileSync(helper, 'export default () => () => {};');
    const [, after] = localPlugin(path);
    expect(after.revision).not.toBe(before.revision);
  });

  it('gives the loader other options when a file in a folder below the plugin changes', () => {
    const path = pluginFile("export { default } from './shared/walk.js';");
    const helper = join(dirname(path), 'shared', 'walk.js');
    mkdirSync(dirname(helper));
    writeFileSync(helper, 'export default () => {};');
    const [, before] = localPlugin(path);
    writeFileSync(helper, 'export default () => () => {};');
    const [, after] = localPlugin(path);
    expect(after.revision).not.toBe(before.revision);
  });

  it('gives the loader other options when the lockfile changes, so a package upgrade builds the pages again', () => {
    const path = pluginFile("export { default } from 'remark-gfm';");
    const lockfile = join(dirname(path), 'pnpm-lock.yaml');
    writeFileSync(lockfile, 'remark-gfm@1.0.0');
    const [, before] = localPlugin(path, lockfile);
    writeFileSync(lockfile, 'remark-gfm@1.0.1');
    const [, after] = localPlugin(path, lockfile);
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

const PLUGIN_LISTS = ['remarkPlugins', 'rehypePlugins', 'recmaPlugins'];

function pluginsIn(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    PLUGIN_LISTS.includes(key) && Array.isArray(child) ? child : pluginsIn(child),
  );
}

const pathOf = (plugin: unknown): unknown => (Array.isArray(plugin) ? plugin[0] : plugin);

function isLocal(plugin: unknown): boolean {
  const path = pathOf(plugin);
  return typeof path === 'string' && (isAbsolute(path) || path.startsWith('.'));
}

describe('next.config MDX plugins', () => {
  it('passes the source revision of every local plugin to the loader', async () => {
    vi.stubEnv('TURBOPACK', '1');
    const { default: nextConfig } = await import('@/next.config');
    const local = pluginsIn(nextConfig.turbopack?.rules).filter(isLocal);
    expect(local.length, 'the config names no local plugin').toBeGreaterThan(0);
    expect(
      local,
      'Turbopack keeps a cached page when only a plugin changed; wrap the path in localPlugin()',
    ).toEqual(local.map((plugin) => localPlugin(String(pathOf(plugin)))));
  });
});
