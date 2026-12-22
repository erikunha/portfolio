import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const workspace = parse(readFileSync(join(process.cwd(), 'pnpm-workspace.yaml'), 'utf8')) as {
  trustPolicy?: string;
  trustPolicyExclude?: string[];
  strictDepBuilds?: boolean;
};

describe('pnpm supply-chain settings', () => {
  it('refuses to resolve a version that lost its publish trust evidence', () => {
    expect(workspace.trustPolicy).toBe('no-downgrade');
  });

  it('exempts only the reviewed chromium-bidi release', () => {
    expect(workspace.trustPolicyExclude).toEqual(['chromium-bidi@157.0.8090-0']);
  });

  it('fails an install on a dependency build script nobody reviewed', () => {
    expect(workspace.strictDepBuilds).toBe(true);
  });
});
