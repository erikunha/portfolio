import { type ShotAddress, shotBytes } from '@/lib/menu-shots/store';
import { HOURS_PER_DAY, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from '@/lib/time/time';

const DAYS_PER_YEAR = 365;
const SECONDS_PER_YEAR = SECONDS_PER_HOUR * HOURS_PER_DAY * DAYS_PER_YEAR;
const HTTP_NOT_FOUND = 404;
const MISSING_CACHE = `public, max-age=${SECONDS_PER_MINUTE}`;
const SHOT_CACHE = `public, max-age=${SECONDS_PER_YEAR}, s-maxage=${SECONDS_PER_YEAR}, immutable`;
const RIFF_FIRST_BYTE = 0x52;

export async function GET(_request: Request, { params }: { params: Promise<ShotAddress> }) {
  const bytes = await shotBytes(await params);
  if (!bytes) {
    return new Response(null, {
      status: HTTP_NOT_FOUND,
      headers: { 'Cache-Control': MISSING_CACHE },
    });
  }
  return new Response(bytes, {
    headers: {
      'Content-Type': bytes[0] === RIFF_FIRST_BYTE ? 'image/webp' : 'image/avif',
      'Cache-Control': SHOT_CACHE,
    },
  });
}
