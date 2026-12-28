import { shellResponses } from '@/content/shell-commands';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { HTTP_STATUS } from '@/lib/http/http-status';

export function generateStaticParams(): { locale: SiteLocale }[] {
  return Object.values(SITE_LOCALE).map((locale) => ({ locale }));
}

const isSiteLocale = (value: string): value is SiteLocale => Object.hasOwn(shellResponses, value);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
): Promise<Response> {
  const { locale } = await params;
  if (!isSiteLocale(locale)) return new Response(null, { status: HTTP_STATUS.notFound });
  return Response.json(shellResponses[locale], {
    headers: {
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
