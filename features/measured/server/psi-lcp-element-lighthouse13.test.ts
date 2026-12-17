import { afterEach, describe, expect, it, vi } from 'vitest';

const METRICS_KEY_MOBILE = 'lh:metrics:mobile';
const REAL_LCP_SELECTOR =
  'main#main-content > section.hero-mobile > div.hero-mobile-content > p.hero-stack';

const mockSet = vi.fn();
vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({ get: vi.fn(), set: mockSet, del: vi.fn(), pipeline: vi.fn() }),
}));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

afterEach(() => {
  vi.resetModules();
  mockSet.mockReset();
  mockFetch.mockReset();
  delete process.env.PSI_API_KEY;
});

const LIGHTHOUSE_13_LCP_BREAKDOWN = {
  id: 'lcp-breakdown-insight',
  details: {
    type: 'list',
    items: [
      {
        type: 'table',
        headings: [
          { key: 'label', label: 'Subpart', valueType: 'text' },
          { key: 'duration', label: 'Duration', valueType: 'ms' },
        ],
        items: [
          { duration: 46.183, label: 'Time to first byte', subpart: 'timeToFirstByte' },
          { duration: 534.868, label: 'Element render delay', subpart: 'elementRenderDelay' },
        ],
      },
      {
        type: 'node',
        lhId: 'page-0-P',
        path: '1,HTML,1,BODY,20,DIV,0,MAIN,1,SECTION,0,DIV,2,P',
        selector: REAL_LCP_SELECTOR,
        boundingRect: { bottom: 361, height: 95, left: 33, right: 379, top: 266, width: 345 },
        snippet: '<p class="hero-stack">',
        nodeLabel:
          'Senior Software Engineer · 8+ years · TypeScript, Python, Node.js, PostgreSQL, …',
      },
    ],
  },
};

function psiResponse(audits: Record<string, unknown>) {
  return {
    ok: true,
    json: async () => ({
      lighthouseResult: {
        lighthouseVersion: '13.7.0',
        categories: {
          performance: { score: 1 },
          accessibility: { score: 1 },
          'best-practices': { score: 1 },
          seo: { score: 1 },
        },
        audits,
      },
    }),
  };
}

async function storedLcpElement(audits: Record<string, unknown>): Promise<unknown> {
  process.env.PSI_API_KEY = 'test-key';
  mockSet.mockResolvedValue('OK');
  mockFetch.mockResolvedValue(psiResponse(audits));
  const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
  await refreshScores('mobile');
  const write = mockSet.mock.calls.find((c) => c[0] === METRICS_KEY_MOBILE);
  return (write?.[1] as { lcpElement?: unknown } | undefined)?.lcpElement;
}

describe('PSI LCP element on a Lighthouse 13 response', () => {
  it('reads the selector from the node item of lcp-breakdown-insight', async () => {
    await expect(
      storedLcpElement({ 'lcp-breakdown-insight': LIGHTHOUSE_13_LCP_BREAKDOWN }),
    ).resolves.toBe(REAL_LCP_SELECTOR);
  });

  it('stays null when the breakdown carries no node item', async () => {
    const tableOnly = {
      details: { type: 'list', items: [LIGHTHOUSE_13_LCP_BREAKDOWN.details.items[0]] },
    };
    await expect(storedLcpElement({ 'lcp-breakdown-insight': tableOnly })).resolves.toBeNull();
  });
});
