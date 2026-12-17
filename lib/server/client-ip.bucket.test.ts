import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: vi.fn() } }));
vi.mock('@upstash/ratelimit', () => ({ Ratelimit: class {} }));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

const forwarded = (value: string) =>
  new NextRequest('http://localhost/api/contact', { headers: { 'x-forwarded-for': value } });

describe('getClientIp rate-limit bucket', () => {
  it('puts every address of one IPv6 /64 in the same bucket so rotating the host part cannot reset a limit', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    const first = getClientIp(forwarded('2001:db8:aaaa:bbbb::1'));
    const second = getClientIp(forwarded('2001:DB8:AAAA:BBBB:1234:5678:9abc:def0'));
    expect(second).toBe(first);
  });

  it('keeps two different IPv6 /64 networks in different buckets', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    expect(getClientIp(forwarded('2001:db8:aaaa:bbbb::1'))).not.toBe(
      getClientIp(forwarded('2001:db8:aaaa:bbbc::1')),
    );
  });

  it('expands a compressed address before taking the /64 prefix', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    expect(getClientIp(forwarded('2001:db8::1'))).toBe(
      getClientIp(forwarded('2001:0db8:0000:0000:ffff:ffff:ffff:ffff')),
    );
  });

  it('treats an IPv4-mapped IPv6 address as the IPv4 address it wraps', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    expect(getClientIp(forwarded('::ffff:203.0.113.7'))).toBe('203.0.113.7');
  });

  it('leaves IPv4 untouched', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    expect(getClientIp(forwarded('203.0.113.7'))).toBe('203.0.113.7');
  });

  it('sends a header value that is not an IP address to the shared unknown bucket', async () => {
    const { getClientIp } = await import('@/lib/server/client-ip');
    expect(getClientIp(forwarded('not-an-ip'))).toBe('unknown');
    expect(getClientIp(forwarded('1.2.3.4.5'))).toBe('unknown');
  });

  describe('the bucket of a client with no valid address', () => {
    const HASHED_IDENTIFIER = /^[0-9a-f]{16}$/;
    const NO_ADDRESS_REQUESTS: Record<string, Record<string, string>> = {
      'no address header': {},
      'a text value': { 'x-forwarded-for': 'not-an-ip' },
      'five octets': { 'x-real-ip': '1.2.3.4.5' },
      'an empty value': { 'x-forwarded-for': '' },
      'the literal unknown': { 'x-forwarded-for': 'unknown' },
      'invalid values in every header': {
        'x-vercel-forwarded-for': 'x',
        'x-real-ip': 'y',
        'x-forwarded-for': 'z',
      },
    };

    async function keyOf(headers: Record<string, string>): Promise<string> {
      const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
      return clientRateLimitKey(new NextRequest('http://localhost/api/ask', { headers }));
    }

    it('is one shared hashed identifier, so leaving out or garbling the address headers never buys a fresh bucket', async () => {
      const keys = await Promise.all(Object.values(NO_ADDRESS_REQUESTS).map(keyOf));
      const repeated = await keyOf({});
      expect(new Set([...keys, repeated]).size).toBe(1);
      expect(repeated).toMatch(HASHED_IDENTIFIER);
    });

    it('is not the bucket of any real client', async () => {
      const shared = await keyOf({});
      const realClients = await Promise.all([
        keyOf({ 'x-forwarded-for': '203.0.113.7' }),
        keyOf({ 'x-forwarded-for': '2001:db8:aaaa:bbbb::1' }),
        keyOf({ 'x-forwarded-for': '::ffff:198.51.100.1' }),
      ]);
      for (const key of realClients) expect(key).not.toBe(shared);
    });
  });
});
