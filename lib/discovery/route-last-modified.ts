import ledger from '@/lib/discovery/sitemap-lastmod.json';

const lastModifiedByRoute: Readonly<Record<string, { lastModified: string }>> = ledger;

export function lastModifiedOf(route: string): string | undefined {
  return lastModifiedByRoute[route]?.lastModified;
}
