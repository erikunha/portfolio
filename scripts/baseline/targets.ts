export const HTML_ROUTES: readonly string[] = [
  '/',
  '/pt',
  '/cv',
  '/pt/cv',
  '/summary',
  '/pt/summary',
  '/privacy',
  '/pt/privacy',
  '/links',
  '/links/en',
  '/design-system',
  '/design-system/components',
  '/design-system/tokens',
  '/design-system/primitives/button',
  '/baseline-unknown-path',
  '/pt/baseline-unknown-path',
];

export const HEADER_TARGETS: readonly string[] = ['/', '/api/healthz', '/api/erik.json', '/og.png'];

export const TEXT_TARGETS: readonly string[] = [
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
  '/.well-known/agent.json',
  '/.well-known/ard.json',
  '/.well-known/security.txt',
  '/site.webmanifest',
  '/speculation-rules.json',
  '/icon.svg',
];

export const JSON_TARGETS: readonly string[] = ['/api/erik.json'];

export const BINARY_TARGETS: readonly string[] = [
  '/og.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
];

export const MCP_PATH = '/api/mcp';
export const MCP_TOOLS_REQUEST = { jsonrpc: '2.0', id: 1, method: 'tools/list' } as const;
export const MCP_ACCEPT = 'application/json, text/event-stream';

const ROOT_ROUTE = '/';
const ROOT_SLUG = 'root';
const SLUG_SEPARATOR = '--';
const PATH_SEPARATOR = '/';

export function routeSlug(route: string): string {
  if (route === ROOT_ROUTE) return ROOT_SLUG;
  return route.replace(/^\//, '').split(PATH_SEPARATOR).join(SLUG_SEPARATOR);
}

export function fileSlug(path: string): string {
  return routeSlug(path).replace(/^\.+/, '');
}
