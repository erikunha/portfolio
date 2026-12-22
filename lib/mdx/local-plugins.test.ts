import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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
