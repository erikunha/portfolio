import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPageMetadata } from '@/app/_lib/build-metadata';
import { linksContent, TIKTOK_URL, YOUTUBE_CHANNEL_URL } from '@/content/links';
import { receiptDelta } from '@/content/profile';
import { cvDocument, cvJsonLdByLocale } from '@/content/reading-views';
import { OG_IMAGE_PATH, PERSON_ID, personSchema, websiteNode } from '@/content/seo';
import { SITE_HTML_LANG, SITE_LOCALE, SITE_OG_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';

vi.mock('next/font/local', () => ({
  default: () => ({ variable: '--font-mock', className: 'mock' }),
}));

const REPO_ROOT = join(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(join(REPO_ROOT, relative), 'utf-8');

describe('ProfilePage JSON-LD per locale', () => {
  it('points the pt page at /pt/cv in Portuguese, and the en page at /cv in English', () => {
    const pt = cvJsonLdByLocale[SITE_LOCALE.pt];
    const en = cvJsonLdByLocale[SITE_LOCALE.en];
    expect(pt.url).toBe(`${social.site}/pt/cv`);
    expect(pt.name).toMatch(/^Erik Cunha · Currículo/);
    expect(pt.inLanguage).toBe(SITE_HTML_LANG[SITE_LOCALE.pt]);
    expect(pt.mainEntity.jobTitle).not.toBe(en.mainEntity.jobTitle);
    expect(en.url).toBe(`${social.site}/cv`);
    expect(en.name).toMatch(/^Erik Cunha · CV/);
    expect(en.inLanguage).toBe(SITE_HTML_LANG[SITE_LOCALE.en]);
  });

  it('references the one Person node by @id on both locales', () => {
    for (const locale of Object.values(SITE_LOCALE)) {
      expect(cvJsonLdByLocale[locale].mainEntity['@id']).toBe(PERSON_ID);
    }
    expect(personSchema['@id']).toBe(PERSON_ID);
    expect(PERSON_ID).toBe('https://www.erikunha.dev/#person');
  });
});

describe('Person JSON-LD', () => {
  it('does not publish a JobPosting or Demand', async () => {
    expect(personSchema).not.toHaveProperty('seeks');
    const { rootJsonLd } = await import('@/app/_composition/RootShell');
    const text = JSON.stringify(rootJsonLd);
    expect(text).not.toContain('JobPosting');
    expect(text).not.toContain('Demand');
  });

  it('carries the og image as its image', () => {
    expect(personSchema.image).toBe(`${social.site}${OG_IMAGE_PATH}`);
  });

  it('keeps availability in the description, not in a structured offer', () => {
    expect(personSchema.hasOccupation.name).toBe(personSchema.jobTitle);
  });
});

describe('root JSON-LD graph', () => {
  it('holds one Person and one WebSite that names the Person as publisher', async () => {
    const { rootJsonLd } = await import('@/app/_composition/RootShell');
    expect(rootJsonLd['@context']).toBe('https://schema.org');
    const types = rootJsonLd['@graph'].map((node) => node['@type']);
    expect(types).toEqual(['Person', 'WebSite']);
    expect(websiteNode.url).toBe(social.site);
    expect(websiteNode.name).toBe(social.siteLabel);
    expect(websiteNode.inLanguage).toEqual([
      SITE_HTML_LANG[SITE_LOCALE.en],
      SITE_HTML_LANG[SITE_LOCALE.pt],
    ]);
    expect(websiteNode.publisher).toEqual({ '@id': PERSON_ID });
  });
});

describe('YouTube and TikTok profile URLs', () => {
  it('are single-sourced from the links content', () => {
    expect(linksContent.pills.find((pill) => pill.id === 'tiktok')?.href).toBe(TIKTOK_URL);
    expect(YOUTUBE_CHANNEL_URL).toBe(`https://www.youtube.com/${linksContent.channel.handle}`);
  });
});

describe('og:locale:alternate', () => {
  const base = {
    title: 't',
    description: 'd',
    canonical: `${social.site}/x`,
  };

  it('names the other locale on a bilingual route', () => {
    const pt = buildPageMetadata({
      ...base,
      ogLocale: SITE_OG_LOCALE[SITE_LOCALE.pt],
      hreflang: { path: '/cv' },
    });
    expect(pt.openGraph).toMatchObject({ alternateLocale: [SITE_OG_LOCALE[SITE_LOCALE.en]] });
    const en = buildPageMetadata({
      ...base,
      ogLocale: SITE_OG_LOCALE[SITE_LOCALE.en],
      hreflang: { path: '/cv' },
    });
    expect(en.openGraph).toMatchObject({ alternateLocale: [SITE_OG_LOCALE[SITE_LOCALE.pt]] });
  });

  it('names nothing on a route without a twin', () => {
    const meta = buildPageMetadata({ ...base, ogLocale: SITE_OG_LOCALE[SITE_LOCALE.en] });
    expect(meta.openGraph).not.toHaveProperty('alternateLocale');
  });

  it('is set on the root metadata, which serves the bilingual home page', async () => {
    const { rootMetadata } = await import('@/app/_composition/RootShell');
    expect(rootMetadata.openGraph).toMatchObject({
      locale: SITE_OG_LOCALE[SITE_LOCALE.en],
      alternateLocale: [SITE_OG_LOCALE[SITE_LOCALE.pt]],
    });
  });
});

describe('/cv contact link', () => {
  it('shows the bare domain and links to the canonical www origin', () => {
    for (const locale of Object.values(SITE_LOCALE)) {
      const link = cvDocument[locale].links.find((entry) => entry.label === social.siteLabel);
      expect(link?.href).toBe(social.site);
    }
  });
});

describe('/api/erik.json document', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('declares a JSON-LD context that names its custom type', async () => {
    const { GET } = await import('@/app/api/erik.json/route');
    const body = (await (await GET()).json()) as Record<string, unknown>;
    const context = body['@context'] as [string, Record<string, string>];
    expect(context[0]).toBe('https://schema.org');
    expect(context[1]).toHaveProperty(body['@type'] as string);
  });

  it('labels last_updated as a UTC date', async () => {
    const { GET } = await import('@/app/api/erik.json/route');
    const body = (await (await GET()).json()) as Record<string, string>;
    expect(body.last_updated_timezone).toBe('UTC');
  });

  it('stamps the UTC calendar date at a Brazil evening that is already tomorrow in UTC', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-05T01:30:00.000Z') });
    const { default: nextConfig } = await import('../next.config');
    expect(nextConfig.env?.BUILD_DATE).toBe('2026-03-05');
  });
});

describe('robots.txt', () => {
  const robots = read('public/robots.txt');
  const AGENTS = [
    'ClaudeBot',
    'Claude-User',
    'Claude-SearchBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'Perplexity-User',
    'Applebot-Extended',
    'Meta-ExternalAgent',
    'Anthropic-AI',
    'Claude-Web',
    'GPTBot',
    'Google-Extended',
    'PerplexityBot',
  ];

  it.each(AGENTS)('allows %s explicitly', (agent) => {
    expect(robots).toContain(`User-agent: ${agent}\nAllow: /\n`);
  });

  it('keeps the sitemap line', () => {
    expect(robots).toContain(`Sitemap: ${social.site}/sitemap.xml`);
  });
});

describe('llms.txt impact lines', () => {
  it('carries the hero LCP receipt', async () => {
    const { heroContent } = await import('@/content/hero');
    const stat = heroContent[SITE_LOCALE.en].stats.find((entry) => entry.label.includes('(LCP)'));
    expect(stat?.value).toBe('−49%');
    expect(read('public/llms.txt')).toContain(`- ${receiptDelta('LCP')} LCP`);
  });

  it('carries the hero conversion receipt', async () => {
    const { heroContent } = await import('@/content/hero');
    const stat = heroContent[SITE_LOCALE.en].stats.find((entry) =>
      entry.label.startsWith('e-commerce conversion'),
    );
    expect(read('public/llms.txt')).toContain(`${stat?.value} conversion`);
  });
});
