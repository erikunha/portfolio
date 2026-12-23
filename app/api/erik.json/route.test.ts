import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/erik.json/route';
import { profile } from '@/content/profile';
import type { HiringProfile } from '@/lib/hiring-profile';

const published = async () => (await (await GET()).json()) as HiringProfile;

describe('/api/erik.json route', () => {
  it('GET returns a JSON 200 response', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
  });

  it('body is typed as a HiringProfile', async () => {
    const body = (await (await GET()).json()) as Record<string, unknown>;
    expect(body['@type']).toBe('HiringProfile');
  });

  it('body exposes the recruiter-facing fields', async () => {
    const body = (await (await GET()).json()) as Record<string, unknown>;
    expect(body.availability).toBeDefined();
    expect(body.stack_primary).toBeDefined();
    expect(Array.isArray(body.stack_primary)).toBe(true);
  });

  it('sets a long-lived public cache header', async () => {
    const res = await GET();
    const cacheControl = res.headers.get('cache-control') ?? '';
    expect(cacheControl).toMatch(/max-age=\d+/);
    const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] ?? '0');
    expect(maxAge).toBeGreaterThanOrEqual(3600);
  });

  it('sets X-Content-Type-Options: nosniff', async () => {
    const res = await GET();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('does not emit X-Request-Id: a static route can only mint a constant', async () => {
    const res = await GET();
    expect(res.headers.get('x-request-id')).toBeNull();
  });
});

describe('/api/erik.json published values', () => {
  it('marks only the ongoing employer as current', async () => {
    const { employers } = await published();

    expect(employers.filter((employer) => employer.current).map(({ name }) => name)).toEqual([
      profile.currentEmployer.name,
    ]);
  });

  it('publishes no blank and no repeated entry in its lists', async () => {
    const { stack_primary, stack_secondary, domains, open_to, seniority } = await published();
    const stack = [...stack_primary, ...stack_secondary];

    for (const list of [stack_primary, stack_secondary, stack, domains, open_to, seniority]) {
      expect(list.length).toBeGreaterThan(0);
      expect(list.filter((entry) => entry.trim() === '')).toEqual([]);
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
