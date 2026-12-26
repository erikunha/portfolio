import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const API_DIR = path.join(process.cwd(), 'app', 'api');
const ROUTE_FILE = 'route.ts';
const OWN_RESPONSE =
  /\bResponse\.json\(|\bnew (?:Next)?Response\(|\bNextResponse\b|\bcreateMcpHandler\(/;

const OWN_SHAPE = [
  '/api/ask',
  '/api/csp-report',
  '/api/erik.json',
  '/api/healthz',
  '/api/mcp',
  '/api/status',
];

function routesWithTheirOwnShape(): string[] {
  return readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === ROUTE_FILE)
    .filter((file) => OWN_RESPONSE.test(readFileSync(path.join(API_DIR, file), 'utf8')))
    .map((file) => `/api/${path.dirname(file).split(path.sep).join('/')}`)
    .sort();
}

function apiChapter(): string {
  const standards = readFileSync(path.join(process.cwd(), 'STANDARDS.md'), 'utf8');
  return /^## 2\. [\s\S]*?(?=^## 3\. )/m.exec(standards)?.[0] ?? '';
}

describe('the JSON envelope of app/api', () => {
  it('is left only by the routes listed as having their own shape', () => {
    expect(routesWithTheirOwnShape()).toEqual(OWN_SHAPE);
  });

  it('has every one of those routes named in the API chapter of STANDARDS.md', () => {
    const chapter = apiChapter();

    expect(OWN_SHAPE.filter((route) => !chapter.includes(`\`${route}\``))).toEqual([]);
  });
});
