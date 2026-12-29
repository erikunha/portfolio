import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

type Policy = Record<string, readonly string[]>;

const POLICY: Policy = {
  'api/ask/route.ts': ['POST'],
  'api/contact-retry/route.ts': ['GET'],
  'api/contact/route.ts': ['POST'],
  'api/csp-report/route.ts': ['POST'],
  'api/city/[version]/route.ts': ['GET'],
  'api/erik.json/route.ts': ['GET'],
  'cities/[locale]/route.ts': ['GET'],
  'api/error-digest/route.ts': ['GET'],
  'api/healthz/route.ts': ['GET'],
  'api/lighthouse/route.ts': ['GET'],
  'api/log/forget/route.ts': ['POST'],
  'api/log/route.ts': ['POST'],
  'api/mcp/route.ts': ['GET', 'POST'],
  'api/measured-revalidate/route.ts': ['POST'],
  'api/psi-refresh/route.ts': ['GET'],
  'api/status/route.ts': ['GET'],
  'api/vitals/route.ts': ['POST'],
  'menu-shots/[prefix]/[locale]/[size]/[kind]/[file]/route.ts': ['GET'],
  'menu-view/[locale]/route.ts': ['GET'],
  'shell-answers/[locale]/route.ts': ['GET'],
};

const HTTP_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT']);
const ROUTE_FILE = /^route\.(?:ts|tsx|js|jsx)$/;
const IMPORT_TIMEOUT_MS = 30_000;

async function exportedMethods(appDir: string): Promise<Policy> {
  const files = readdirSync(appDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => ROUTE_FILE.test(path.basename(file)))
    .sort();
  const entries = await Promise.all(
    files.map(async (file) => {
      const module: object = await import(path.join(appDir, file));
      const methods = Object.keys(module).filter((key) => HTTP_METHODS.has(key));
      return [file.split(path.sep).join('/'), methods.sort()] as const;
    }),
  );
  return Object.fromEntries(entries);
}

function policyViolations(actual: Policy, policy: Policy): string[] {
  const routes = [...new Set([...Object.keys(actual), ...Object.keys(policy)])].sort();
  return routes.flatMap((route) => {
    const exported = actual[route];
    const allowed = policy[route];
    if (!allowed) return [`${route}: route is not in the policy`];
    if (!exported) return [`${route}: in the policy but the route file is gone`];
    return [
      ...exported.filter((m) => !allowed.includes(m)).map((m) => `${route}: ${m} added`),
      ...allowed.filter((m) => !exported.includes(m)).map((m) => `${route}: ${m} removed`),
    ];
  });
}

describe('route method policy', () => {
  it(
    'every route under app exports exactly the methods the policy names',
    async () => {
      const actual = await exportedMethods(path.join(process.cwd(), 'app'));
      expect(policyViolations(actual, POLICY)).toEqual([]);
    },
    IMPORT_TIMEOUT_MS,
  );
});

describe('route method policy on a temporary app directory', () => {
  const roots: string[] = [];

  function appWith(routes: Record<string, string>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'route-policy-'));
    roots.push(root);
    for (const [route, source] of Object.entries(routes)) {
      mkdirSync(path.join(root, path.dirname(route)), { recursive: true });
      writeFileSync(path.join(root, route), source);
    }
    return root;
  }

  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  const GET = 'export function GET() {}\n';
  const POST = 'export const POST = () => {};\n';

  it.each<[string, Record<string, string>, Policy, string[]]>([
    [
      'an added method',
      { 'api/a/route.ts': `${GET}${POST}` },
      { 'api/a/route.ts': ['GET'] },
      ['api/a/route.ts: POST added'],
    ],
    [
      'a removed method',
      { 'api/b/route.ts': GET },
      { 'api/b/route.ts': ['GET', 'POST'] },
      ['api/b/route.ts: POST removed'],
    ],
    [
      'an unlisted route, outside api too',
      { 'feed.xml/route.ts': GET },
      {},
      ['feed.xml/route.ts: route is not in the policy'],
    ],
    [
      'a listed route whose file is gone',
      { 'api/c/page.ts': GET },
      { 'api/c/route.ts': ['GET'] },
      ['api/c/route.ts: in the policy but the route file is gone'],
    ],
  ])('reports %s', async (_name, routes, policy, expected) => {
    const actual = await exportedMethods(appWith(routes));
    expect(policyViolations(actual, policy)).toEqual(expected);
  });

  it('reads all seven HTTP methods and ignores every other export', async () => {
    const all = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];
    const source = all.map((method) => `export function ${method}() {}\n`).join('');
    const root = appWith({ 'api/d/route.ts': `${source}export const maxDuration = 60;\n` });
    expect(await exportedMethods(root)).toEqual({ 'api/d/route.ts': all });
  });
});
