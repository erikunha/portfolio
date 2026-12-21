import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { gitLog } from '@/content/git-log';
import { projects } from '@/content/projects';
import { ProjectSchema } from '@/content/schemas';
import { SITE_LOCALE } from '@/content/site-locale';
import { ProjectsContent, ProjectsSection } from './ProjectsSection';

describe('Projects', () => {
  it('rejects missing companies and OSS entries without valid links', () => {
    const oss = projects[SITE_LOCALE.en].find((project) => project.kind === 'oss');
    expect(oss).toBeDefined();
    expect(ProjectSchema.safeParse({ ...oss, company: '' }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...oss, url: undefined }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...oss, url: 'not-a-url' }).success).toBe(false);
  });

  it('renders every card with a company and the accessible OSS links', () => {
    const { container: doc } = render(<ProjectsContent locale={SITE_LOCALE.en} />);
    const cards = within(doc).getAllByRole('listitem');
    expect(cards).toHaveLength(projects[SITE_LOCALE.en].length);
    for (const card of cards) {
      const coNode = card.querySelector('.project-co')?.cloneNode(true) as HTMLElement;
      for (const hidden of coNode.querySelectorAll('.sr-only')) hidden.remove();
      const co = coNode.textContent ?? '';
      const isOss =
        within(within(card).getByRole('heading', { level: 3 })).queryByRole('link') !== null;
      expect(
        co,
        'professional cards read "@ COMPANY_NAME" with underscores as in r106; open-source cards leave the label blank',
      ).toMatch(isOss ? /^$/ : /^@ [A-Z0-9]+(?:_[A-Z0-9]+)*$/);
      expect(within(card).getByRole('heading', { level: 3 })).not.toBeNull();
    }
    const links = within(doc)
      .getAllByRole('heading', { level: 3 })
      .flatMap((heading) => within(heading).queryAllByRole('link'));
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://github.com/JustFly1984/react-google-maps-api/pull/3266',
      'https://github.com/erikunha/portfolio',
      'https://github.com/erikunha/VisionLens',
      'https://github.com/erikunha/ledgerlens',
      'https://github.com/erikunha/vault-of-loci',
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(link.textContent).toContain('(opens in a new tab)');
    }
  });

  it('links each professional company label to the matching employer site', () => {
    const { container: doc } = render(<ProjectsContent locale={SITE_LOCALE.en} />);
    const cards = within(doc).getAllByRole('listitem');
    cards.forEach((card, index) => {
      const project = projects[SITE_LOCALE.en][index];
      const link = card.querySelector('.project-co a');
      if (project?.kind === 'oss') {
        expect(link, `${project.name} is open source and has no employer`).toBeNull();
        return;
      }
      const employer = gitLog[SITE_LOCALE.en].find((entry) =>
        entry.company.startsWith(project?.company ?? ''),
      );
      expect(employer, `${project?.company} must be an employer in the career log`).toBeDefined();
      if (!employer?.companyUrl) {
        expect(link, `${project?.company} names no client and so links nowhere`).toBeNull();
        expect(card.querySelector('.project-co')?.textContent).toContain(
          project?.company.toUpperCase().replaceAll(' ', '_'),
        );
        return;
      }
      expect(link?.getAttribute('href')).toBe(employer.companyUrl);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link?.textContent).toContain('(opens in a new tab)');
    });
  });

  it('discloses every external link in Portuguese on the Portuguese page', () => {
    const { container: doc } = render(<ProjectsContent locale={SITE_LOCALE.pt} />);
    const links = within(doc)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('target') === '_blank');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.textContent).toContain('(abre em uma nova guia)');
      expect(link.textContent).not.toContain('opens in a new tab');
    }
  });

  it('renders one set of canonical card content for the responsive layout', () => {
    const { container: doc } = render(<ProjectsSection locale={SITE_LOCALE.en} />);
    expect(doc.querySelectorAll('.projects-grid')).toHaveLength(1);
    for (const project of projects[SITE_LOCALE.en]) {
      expect(doc.textContent).toContain(project.name);
      expect(doc.textContent).toContain(project.description);
    }
    expect(doc.textContent).not.toContain('SERVICE_OPS_CONSOLE');
    expect(doc.textContent).not.toContain('CARE_OPS');
  });

  it('attaches six receipts to Projects without a standalone receipts section', () => {
    const { container: doc } = render(<ProjectsSection locale={SITE_LOCALE.en} />);
    expect(
      within(doc).getByRole('heading', { name: 'PERF_RECEIPTS --HARD-NUMBERS' }).textContent,
    ).toBe('PERF_RECEIPTS --HARD-NUMBERS');
    expect(
      within(within(doc).getAllByRole('list')[1] as HTMLElement).getAllByRole('listitem'),
    ).toHaveLength(6);
    expect(doc.querySelector('#sec-perf-receipts')).not.toBeNull();
    expect(within(doc).getAllByRole('region')).toHaveLength(1);
    expect(doc.querySelectorAll('section')).toHaveLength(1);
    expect(
      within(within(doc).getAllByRole('list')[0] as HTMLElement).getAllByRole('listitem'),
    ).toHaveLength(projects[SITE_LOCALE.en].length);
  });
});
