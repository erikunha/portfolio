import { CITIES } from '@/content/cities';
import { buildPlaces, PLACE_LANGUAGES } from '@/lib/timezone/places';

const HTTP_NOT_FOUND = 404;

export function generateStaticParams() {
  return PLACE_LANGUAGES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const language = PLACE_LANGUAGES.find((candidate) => candidate === locale);
  if (!language) return new Response(null, { status: HTTP_NOT_FOUND });
  return Response.json(buildPlaces(language, CITIES), {
    headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
  });
}
