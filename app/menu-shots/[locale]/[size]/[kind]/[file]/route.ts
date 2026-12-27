import { type ShotAddress, shotBytes } from '@/lib/menu-shots/store';
import { HOURS_PER_DAY, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from '@/lib/time/time';

const SECONDS_PER_DAY = SECONDS_PER_HOUR * HOURS_PER_DAY;
const HTTP_NOT_FOUND = 404;
const MISSING_CACHE = `public, max-age=${SECONDS_PER_MINUTE}`;

const SHOT_CACHE = `public, max-age=${SECONDS_PER_HOUR}, s-maxage=${SECONDS_PER_HOUR}, stale-while-revalidate=${SECONDS_PER_DAY}, stale-if-error=${SECONDS_PER_DAY}`;

export async function GET(_request: Request, { params }: { params: Promise<ShotAddress> }) {
  const bytes = await shotBytes(await params);
  if (!bytes) {
    return new Response(null, {
      status: HTTP_NOT_FOUND,
      headers: { 'Cache-Control': MISSING_CACHE },
    });
  }
  return new Response(bytes, {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': SHOT_CACHE },
  });
}
