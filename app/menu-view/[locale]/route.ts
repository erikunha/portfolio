import {
  measuredRates,
  readAskMetrics,
} from '@/app/_composition/AiMetricsSection/ask-metrics-reading';
import { SITE_LOCALES } from '@/content/site-locale';
import { menuViewMarkup } from '@/features/chrome/ui/SectionMenu/view-markup';

const HTTP_NOT_FOUND = 404;

export function generateStaticParams() {
  return SITE_LOCALES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const requested = (await params).locale;
  const locale = SITE_LOCALES.find((known) => known === requested);
  if (!locale) return new Response(null, { status: HTTP_NOT_FOUND });
  const { metrics } = await readAskMetrics();
  return new Response(menuViewMarkup(locale, measuredRates(locale, metrics)), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
