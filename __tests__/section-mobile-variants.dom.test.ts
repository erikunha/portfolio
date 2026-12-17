import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/Module', () => ({
  Module: (props: { children?: ReactNode }) => props.children,
}));

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: () =>
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  })),
}));

import { projects } from '@/content/projects';
import { SITE_LOCALE } from '@/content/site-locale';
import { GitLogContent } from '@/features/home/career/ui/GitLogSection';
import { GuitarContent } from '@/features/home/guitar/ui/GuitarSection';
import { ProjectsContent } from '@/features/home/projects/ui/ProjectsSection';

describe('responsive section mobile variants', () => {
  it('GuitarContent renders one responsive tree for mobile and desktop UAs', async () => {
    const el = await GuitarContent({ locale: SITE_LOCALE.en });
    const html = renderToStaticMarkup(el);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('.guitar-presentation')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-testid="eq-spectrum"]')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-testid^="stat-"]')).toHaveLength(4);
    expect(doc.querySelectorAll('img')).toHaveLength(1);
    expect(html).not.toContain('guitar-mobile');
    expect(html).not.toContain('guitar-desktop');

    await vi.mocked(headers).withImplementation(
      async () => new Headers({ 'user-agent': 'Desktop' }),
      async () => {
        const desktopHtml = renderToStaticMarkup(await GuitarContent({ locale: SITE_LOCALE.en }));
        expect(html).toBe(desktopHtml);
      },
    );
  });

  it('ProjectsContent emits the shared cards and canonical copy when UA is mobile', async () => {
    const el = await ProjectsContent({ locale: SITE_LOCALE.en });
    const html = renderToStaticMarkup(el);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('.projects-grid')).toHaveLength(1);
    const cards = Array.from(doc.querySelectorAll('.project-card'));
    expect(cards).toHaveLength(projects[SITE_LOCALE.en].length);
    for (const [index, project] of projects[SITE_LOCALE.en].entries()) {
      expect(cards[index]?.querySelector('.project-name')?.textContent).toContain(project.name);
      expect(cards[index]?.querySelector('.project-desc')?.textContent).toBe(project.description);
    }
  });

  it('GitLogContent renders one responsive log regardless of UA', () => {
    const html = renderToStaticMarkup(GitLogContent({ locale: SITE_LOCALE.en }));
    expect(html).toContain('data-testid="career-log"');
    expect(html).not.toContain('career-mobile');
    expect(html).not.toContain('career-desktop');
  });
});
