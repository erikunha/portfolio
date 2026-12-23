import { render, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { companyLinkCopy } from '@/content/company-link';
import { gitLog } from '@/content/git-log';
import { READING_PATHS } from '@/content/reading-views';
import { SITE_LOCALE } from '@/content/site-locale';
import { GitLogContent, GitLogSection } from './GitLogSection';

vi.mock('next/headers', () => ({
  headers: () => {
    throw new Error('Career must render without request headers');
  },
}));

describe('career git log', () => {
  it('renders eight jobs in one ordered log with complete resume facts', () => {
    const { container: host } = render(<GitLogContent locale={SITE_LOCALE.en} />);
    expect(within(host).getAllByRole('list')).toHaveLength(1);
    const log = within(host).getByRole('list');
    expect(within(host).getByTestId('career-log')).toContainElement(log);
    expect(log.tagName).toBe('OL');
    expect(log).toHaveClass('career-commits');
    const jobs = within(log).getAllByRole('listitem');
    expect(jobs).toEqual(Array.from(log.children));
    expect(jobs).toHaveLength(8);
    gitLog[SITE_LOCALE.en].forEach((job, index) => {
      const row = jobs[index];
      expect(row?.textContent).toContain(job.role.toUpperCase());
      expect(row?.textContent).toContain(job.location.replace(', Brazil', ', BR'));
      expect(row?.textContent).toContain(job.date);
      expect(row?.textContent).toContain(job.body.join(' '));
      expect(row?.textContent).toContain(job.hash.slice(0, 7));
      expect(row?.textContent).toContain(` · ${job.workMode}`);
      expect(row?.querySelector('[aria-hidden="true"]')?.textContent).toMatch(/^\*\n\|/);
      expect(row?.querySelector('.career-hash')?.getAttribute('aria-hidden')).toBe('true');
      expect(row?.querySelector('.career-decoration')?.getAttribute('aria-hidden')).toBe('true');
    });
    expect(host.querySelector('pre')).toBeNull();
    expect(host.textContent).not.toContain('AuthorDate:');
    expect(host.textContent).toContain('git log --oneline --decorate --graph ~/career');
  });

  it('includes credentials once inside Career and retains a usable CV action', () => {
    const { container: host } = render(<GitLogSection locale={SITE_LOCALE.en} />);
    const career = within(host).getByRole('region', { name: 'Career' });
    expect(career.id).toBe('sec-git-log');
    expect(career.textContent).toContain("git tag --list 'cert/*'");
    expect(career?.textContent).toContain("git tag --list 'edu/*'");
    expect(career?.textContent).toContain("git tag --list 'community/*'");
    const action = within(career).getByRole('link', { name: 'VIEW_CV' });
    expect(action?.textContent).toBe('VIEW_CV');
    expect(action?.getAttribute('href')).toBe(READING_PATHS.cv);
    expect(host.querySelectorAll('#sec-credentials')).toHaveLength(1);
  });

  it('links every company that has a site to it, with an accessible name that holds the company', () => {
    const { container: host } = render(<GitLogContent locale={SITE_LOCALE.en} />);
    const rows = within(host).getAllByRole('listitem');
    expect(rows).toHaveLength(gitLog[SITE_LOCALE.en].length);
    gitLog[SITE_LOCALE.en].forEach((job, index) => {
      const links = within(rows[index] as HTMLElement).queryAllByRole('link');
      if (!job.companyUrl) {
        expect(links, `${job.company} names no client and so links nowhere`).toHaveLength(0);
        expect(rows[index]?.querySelector('.career-company')?.textContent?.toUpperCase()).toContain(
          job.company.replaceAll(' ', '_').toUpperCase(),
        );
        return;
      }
      expect(links, `${job.company} must have exactly one company link`).toHaveLength(1);
      const link = links[0];
      expect(link?.getAttribute('href')).toBe(job.companyUrl);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link?.closest('.career-head')).not.toBeNull();
      expect(link?.textContent?.toUpperCase()).toContain(
        job.company.split(' (')[0]?.replaceAll(' ', '_').toUpperCase(),
      );
      expect(link?.textContent).toContain(companyLinkCopy[SITE_LOCALE.en].disclosure);
      const detail = job.company.includes(' (') ? job.company.slice(job.company.indexOf(' (')) : '';
      expect(
        rows[index]?.querySelector('.career-company')?.textContent?.toUpperCase(),
        'the parenthetical stays visible next to the linked brand',
      ).toContain(detail.toUpperCase());
      expect(link?.closest('[aria-hidden="true"]')).toBeNull();
    });
  });
});
