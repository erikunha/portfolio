import {
  type CityEdition,
  cityEditions,
  latestEditions,
} from '@/features/home/github/server/city-source';
import { err } from '@/lib/server/route';

const NOT_FOUND = 404;
const FOR_GOOD = 'public, max-age=31536000, immutable';

const among = (editions: readonly CityEdition[], version: string) =>
  editions.find((edition) => edition.version === version);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ version: string }> },
): Promise<Response> {
  const { version } = await params;
  const edition = among(await cityEditions(), version) ?? among(await latestEditions(), version);
  if (!edition) {
    return err({
      requestId: crypto.randomUUID(),
      status: NOT_FOUND,
      code: 'not_found',
      message: 'This version of the city data is gone.',
      extraHeaders: { 'Cache-Control': 'no-store' },
    });
  }
  return Response.json(edition.file, {
    headers: { 'Cache-Control': FOR_GOOD, 'X-Content-Type-Options': 'nosniff' },
  });
}
