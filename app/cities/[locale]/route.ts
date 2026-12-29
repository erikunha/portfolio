import { CITIES } from '@/content/cities';
import { buildPlaces } from '@/lib/timezone/build-places';
import { PLACE_LANGUAGES } from '@/lib/timezone/place-lookup';
import { encodePlaces } from '@/lib/timezone/place-wire';

const HTTP_NOT_FOUND = 404;

export function generateStaticParams() {
  return PLACE_LANGUAGES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const language = PLACE_LANGUAGES.find((candidate) => candidate === locale);
  if (!language) return new Response(null, { status: HTTP_NOT_FOUND });
  return Response.json(encodePlaces(buildPlaces(language, CITIES)), {
    headers: {
      'cache-control': 'public, max-age=0, must-revalidate',
      'x-robots-tag': 'noindex',
    },
  });
}
