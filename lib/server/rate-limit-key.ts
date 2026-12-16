import 'server-only';

import { getClientIp } from '@/lib/server/client-ip';
import { hashIp } from '@/lib/server/ip-hash';

declare const rateLimitIdentifierBrand: unique symbol;

export type RateLimitIdentifier = string & { readonly [rateLimitIdentifierBrand]: true };

export async function clientRateLimitKey(req: { headers: Headers }): Promise<RateLimitIdentifier> {
  return (await hashIp(getClientIp(req))) as RateLimitIdentifier;
}
