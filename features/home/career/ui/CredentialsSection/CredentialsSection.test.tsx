import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { communityEvent } from '@/content/community';
import { careerCredentials, credentials } from '@/content/credentials';
import { education, educationTags } from '@/content/education';
import { SITE_LOCALE } from '@/content/site-locale';
import { CredentialsSection } from './CredentialsSection';

describe('career tag groups', () => {
  it('keeps certifications and education in separate named groups', () => {
    render(<CredentialsSection locale={SITE_LOCALE.en} />);
    const certifications = within(screen.getByRole('group', { name: 'Certifications' }));
    const educationGroup = within(screen.getByRole('group', { name: 'Education' }));
    expect(certifications.getAllByRole('listitem')).toHaveLength(3);
    expect(certifications.getByText('cert/ANGULAR_DEVELOPER')).toBeInTheDocument();
    expect(certifications.getByText('IELTS_GENERAL_TRAINING')).toBeInTheDocument();
    expect(certifications.getByText('WES_VERIFIED')).toBeInTheDocument();
    expect(certifications.queryByText('edu/MBA_AI_ENG')).toBeNull();
    expect(educationGroup.getAllByRole('listitem')).toHaveLength(3);
    expect(educationGroup.getByText('edu/MBA_AI_ENG')).toBeInTheDocument();
    expect(educationGroup.getByText('Instituto Infnet (online)')).toBeInTheDocument();
    expect(educationGroup.getByText('in progress')).toBeInTheDocument();
    expect(educationGroup.getByText('CICCC, Vancouver')).toBeInTheDocument();
    expect(educationGroup.getByText('2023-2024')).toBeInTheDocument();
    expect(educationGroup.getByText('UNISAL, Campinas')).toBeInTheDocument();
    expect(educationGroup.getByText('2015-2020')).toBeInTheDocument();
    expect(educationGroup.queryByText('WES_VERIFIED')).toBeNull();
  });

  it('renders community separately with canonical talk count and CFP status', () => {
    render(<CredentialsSection locale={SITE_LOCALE.en} />);
    const community = within(screen.getByRole('group', { name: 'Community' }));
    expect(
      community.getByText('community/DEVOPSDAYS_CAMPINAS · 2024 · CO-ORGANIZER'),
    ).toBeInTheDocument();
    expect(community.getAllByRole('listitem')).toHaveLength(1);
    for (const bullet of communityEvent[SITE_LOCALE.en].bullets) {
      expect(community.getByText(bullet)).toBeInTheDocument();
    }
    expect(
      community.getByText(`status: ${communityEvent[SITE_LOCALE.en].statusLine}`),
    ).toBeInTheDocument();
  });

  it('links the event heading to the event page with an accessible new-tab label', () => {
    render(<CredentialsSection locale={SITE_LOCALE.en} />);
    const community = within(screen.getByRole('group', { name: 'Community' }));
    const links = community.getAllByRole('link');
    expect(
      links,
      'the community group renders one link, the event page: the program and organizers reference line is not in the approved prototype',
    ).toHaveLength(1);
    const anchor = links[0];
    expect(anchor?.getAttribute('href')).toBe(communityEvent[SITE_LOCALE.en].link.href);
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(
      within(anchor as HTMLElement).getByText(communityEvent[SITE_LOCALE.en].newTabLabel),
    ).toBeInTheDocument();
    expect(
      community.getByRole('link', {
        name: new RegExp(`${communityEvent[SITE_LOCALE.en].name}.*opens in a new tab`),
      }),
    ).toBe(anchor);
  });

  it('breaks each typed command only at its spaces, so a narrow screen never splits a flag', () => {
    render(<CredentialsSection locale={SITE_LOCALE.en} />);
    const { prompt } = careerCredentials[SITE_LOCALE.en];
    for (const heading of screen.getAllByRole('heading', { level: 3 })) {
      const typed = within(heading).getByText(
        (_, node) => !!node?.hasAttribute('data-type-reveal'),
      );
      const words = within(typed)
        .getAllByText((_, node) => !!node?.classList.contains('cmd-word'))
        .map((word) => word.textContent);
      expect(typed.textContent).toBe(`${prompt} ${words.join(' ')}`);
    }
  });

  it('can repeat the groups without duplicate heading IDs', () => {
    render(
      <>
        <CredentialsSection locale={SITE_LOCALE.en} />
        <CredentialsSection locale={SITE_LOCALE.en} />
      </>,
    );
    const headings = screen.getAllByRole('heading', { level: 3 });
    for (const heading of headings) expect(heading.id).toBeTruthy();
    expect(headings).toHaveLength(6);
    expect(new Set(headings.map((heading) => heading.id)).size).toBe(headings.length);
    for (const group of screen.getAllByRole('group')) {
      const label = group.getAttribute('aria-labelledby');
      expect(headings.some((heading) => heading.id === label)).toBe(true);
    }
  });

  it('names the resume degrees and keeps the home badges short', () => {
    expect(education[SITE_LOCALE.en].map((entry) => entry.degree)).toEqual([
      'MBA (Lato Sensu), AI Engineering, Machine Learning and Deep Learning',
      'Web Development Co-op Diploma',
      'B.S. Information Systems',
    ]);
    expect(educationTags(SITE_LOCALE.en).map((entry) => entry.badge)).toEqual([
      'Instituto Infnet (online)',
      'CICCC, Vancouver',
      'UNISAL, Campinas',
    ]);
    expect(credentials.map((entry) => entry.label)).toEqual([
      'ANGULAR_DEVELOPER',
      'ENGLISH',
      'INTL_DEGREE',
    ]);
  });
});
