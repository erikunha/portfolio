const FETCH_SITE_HEADER = 'sec-fetch-site';
const OWN_PAGE_FETCH_SITES: ReadonlySet<string> = new Set(['same-origin', 'none']);

export function isCrossSiteRequest(req: Request): boolean {
  const site = req.headers.get(FETCH_SITE_HEADER);
  return site !== null && !OWN_PAGE_FETCH_SITES.has(site);
}

function hasForeignOrigin(req: Request): boolean {
  if (req.headers.has(FETCH_SITE_HEADER)) return false;
  const origin = req.headers.get('origin');
  if (origin === null) return false;
  if (!URL.canParse(origin)) return true;
  return new URL(origin).host !== req.headers.get('host')?.toLowerCase();
}

export function isForeignRequest(req: Request): boolean {
  return isCrossSiteRequest(req) || hasForeignOrigin(req);
}
