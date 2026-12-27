import { computeRoute } from '@vercel/analytics';
import { expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import { FAILED_ADDRESS_MARK } from '@/lib/errors/failed-address';

const PATHS = sitemap().map(({ url }) => new URL(url).pathname);

it.each(PATHS)('lets analytics count a failed %s as that route', (pathname) => {
  const searchParams = Object.fromEntries(new URLSearchParams(FAILED_ADDRESS_MARK));
  expect(computeRoute(pathname, searchParams)).toBe(pathname);
});
