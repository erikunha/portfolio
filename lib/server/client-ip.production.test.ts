import { afterEach, describe, expect, it, vi } from 'vitest';
import { getClientIp } from '@/lib/server/client-ip';

const withHeaders = (headers: Record<string, string>) => ({ headers: new Headers(headers) });

const PLATFORM_IP = '203.0.113.1';
const SPOOFED = { 'x-real-ip': '198.51.100.7', 'x-forwarded-for': '198.51.100.8' };

const DEPLOYED = [
  { where: 'the platform, whatever NODE_ENV says', vercel: '1', nodeEnv: 'development' },
  { where: 'a production build off the platform', vercel: '', nodeEnv: 'production' },
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(DEPLOYED)('getClientIp on $where', ({ vercel, nodeEnv }) => {
  const deploy = () => {
    vi.stubEnv('VERCEL', vercel);
    vi.stubEnv('NODE_ENV', nodeEnv);
  };

  it('puts a request with only spoofable headers in the shared bucket', () => {
    deploy();
    expect(getClientIp(withHeaders(SPOOFED))).toBe('unknown');
    expect(getClientIp(withHeaders({ ...SPOOFED, 'x-vercel-forwarded-for': 'garbled' }))).toBe(
      'unknown',
    );
  });

  it('still reads the platform header', () => {
    deploy();
    expect(getClientIp(withHeaders({ ...SPOOFED, 'x-vercel-forwarded-for': PLATFORM_IP }))).toBe(
      PLATFORM_IP,
    );
  });
});

describe('getClientIp in local development', () => {
  it('still reads the forwarded headers off the platform', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('NODE_ENV', 'development');
    expect(getClientIp(withHeaders({ 'x-forwarded-for': '198.51.100.8' }))).toBe('198.51.100.8');
  });
});
