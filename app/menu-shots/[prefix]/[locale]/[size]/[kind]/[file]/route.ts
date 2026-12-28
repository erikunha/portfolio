import { isLocalStore, type ShotAddress, shotBytes } from '@/lib/menu-shots/store';
import { HOURS_PER_DAY, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from '@/lib/time/time';

const DAYS_PER_YEAR = 365;
const SECONDS_PER_YEAR = SECONDS_PER_HOUR * HOURS_PER_DAY * DAYS_PER_YEAR;
const HTTP_NOT_FOUND = 404;
const MISSING_CACHE = `public, max-age=${SECONDS_PER_MINUTE}`;
const SHOT_CACHE = `public, max-age=${SECONDS_PER_YEAR}, s-maxage=${SECONDS_PER_YEAR}, immutable`;
const LOCAL_CACHE = 'no-store';
const BRAND_END = 12;

function contentTypeOf(bytes: Uint8Array) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, BRAND_END));
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return 'image/webp';
  return head.endsWith('ftypavif') ? 'image/avif' : null;
}

export async function GET(_request: Request, { params }: { params: Promise<ShotAddress> }) {
  const bytes = await shotBytes(await params);
  const type = bytes && contentTypeOf(bytes);
  if (!type) {
    return new Response(null, {
      status: HTTP_NOT_FOUND,
      headers: { 'Cache-Control': MISSING_CACHE },
    });
  }
  return new Response(bytes, {
    headers: { 'Content-Type': type, 'Cache-Control': isLocalStore() ? LOCAL_CACHE : SHOT_CACHE },
  });
}
