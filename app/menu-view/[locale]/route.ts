import {
  measuredRates,
  readAskMetrics,
} from '@/app/_composition/AiMetricsSection/ask-metrics-reading';
import { SITE_LOCALES } from '@/content/site-locale';
import { menuViewMarkup } from '@/features/chrome/ui/SectionMenu/view-markup';
import { shotPrefix } from '@/lib/menu-shots/store';
import { SECONDS_PER_MINUTE } from '@/lib/time/time';

const HTTP_NOT_FOUND = 404;

export function generateStaticParams() {
  return SITE_LOCALES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const requested = (await params).locale;
  const locale = SITE_LOCALES.find((known) => known === requested);
  if (!locale) return new Response(null, { status: HTTP_NOT_FOUND });
  const [{ metrics }, prefix] = await Promise.all([readAskMetrics(), shotPrefix()]);
  return new Response(menuViewMarkup(locale, measuredRates(locale, metrics), prefix), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...(prefix === 'none' && { 'Cache-Control': `public, max-age=${SECONDS_PER_MINUTE}` }),
    },
  });
}
