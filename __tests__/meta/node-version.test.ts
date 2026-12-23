import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  engines: { node: string };
  devDependencies: Record<string, string>;
};
const pinned = readFileSync('.nvmrc', 'utf8').trim();
const [major] = pinned.split('.');

describe('the Node version', () => {
  it('is one major in engines, which Vercel builds and runs with, and the one CI installs from .nvmrc', () => {
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.engines.node).toBe(`${major}.x`);
  });

  it('is the major the type definitions describe', () => {
    expect(pkg.devDependencies['@types/node']).toMatch(new RegExp(`^\\^${major}\\.`));
  });
});
