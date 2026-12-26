import type { BrowserContext, Page } from '@playwright/test';

export const PUBLIC_ROUTES = {
  home: ['/', '/pt'],
  reading: ['/cv', '/pt/cv', '/summary', '/pt/summary', '/privacy', '/pt/privacy'],
  links: ['/links', '/links/en'],
  notFound: ['/this-route-does-not-exist', '/pt/rota-que-nao-existe'],
} as const;

export const BADGE_ROUTE = '/design-system/primitives/badge';

export async function drainRoutes(target: Page | BrowserContext): Promise<void> {
  await target.unrouteAll({ behavior: 'wait' });
}
