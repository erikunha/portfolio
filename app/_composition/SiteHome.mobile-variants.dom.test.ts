import { within } from '@testing-library/dom';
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

import { guitarPresentation } from '@/content/guitar-rig';
import { projects } from '@/content/projects';
import { SITE_LOCALE } from '@/content/site-locale';
import { GitLogContent } from '@/features/home/career/ui/GitLogSection/GitLogSection';
import { GuitarContent } from '@/features/home/guitar/ui/GuitarSection/GuitarSection';
import { ProjectsContent } from '@/features/home/projects/ui/ProjectsSection/ProjectsSection';

describe('responsive section mobile variants', () => {
  it('GuitarContent renders one responsive tree for mobile and desktop UAs', async () => {
    const el = await GuitarContent({ locale: SITE_LOCALE.en });
    const html = renderToStaticMarkup(el);
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(doc.querySelectorAll('.guitar-presentation')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-testid="eq-spectrum"]')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-testid^="stat-"]')).toHaveLength(4);
    expect(
      within(doc).getAllByRole('img', { name: guitarPresentation[SITE_LOCALE.en].photo.alt }),
    ).toHaveLength(1);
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
    const doc = document.createElement('div');
    doc.innerHTML = html;
    const list = within(doc).getByRole('list');
    expect(Array.from(doc.querySelectorAll('.projects-grid'))).toEqual([list]);
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toEqual(Array.from(doc.querySelectorAll('.project-card')));
    expect(cards).toHaveLength(projects[SITE_LOCALE.en].length);
    for (const [index, project] of projects[SITE_LOCALE.en].entries()) {
      const card = cards[index] as HTMLElement;
      expect(
        within(card).getByRole('heading', {
          level: 3,
          name: (name) => name.replaceAll('_ ', '_').includes(project.name),
        }).textContent,
      ).toContain(project.name);
      expect(within(card).getByText(project.description).textContent).toBe(project.description);
    }
  });

  it('GitLogContent renders one responsive log regardless of UA', () => {
    const html = renderToStaticMarkup(GitLogContent({ locale: SITE_LOCALE.en }));
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(within(doc).getByRole('list')).toBeTruthy();
    expect(html).toContain('data-testid="career-log"');
    expect(html).not.toContain('career-mobile');
    expect(html).not.toContain('career-desktop');
  });
});
