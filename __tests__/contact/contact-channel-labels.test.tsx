import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { ContactSection } from '@/features/contact/ui/ContactSection/ContactSection';

const ARROW_GLYPH = '↗';
const GITHUB_NAME = 'github.com/erikunha (opens in a new tab)';

function spokenWords(text: string): string {
  return text.replace(ARROW_GLYPH, '').replaceAll('_', ' ').trim().toLowerCase();
}

function expectLabelInName(link: HTMLAnchorElement): void {
  const visible = spokenWords(link.textContent ?? '');
  const name = (link.getAttribute('aria-label') ?? '').toLowerCase();
  expect(
    name.includes(visible),
    `WCAG 2.5.3: the accessible name "${name}" must contain the visible words "${visible}" in order, or voice control cannot activate the link by what it reads`,
  ).toBe(true);
}

function renderChannels(): HTMLElement {
  const host = document.createElement('div');
  document.createDocumentFragment().append(host);
  host.innerHTML = renderToStaticMarkup(<ContactSection locale={SITE_LOCALE.en} />);
  return within(host).getByRole('region', { name: contactCopy[SITE_LOCALE.en].channels.title });
}

function channelLinks(card: HTMLElement, href: string) {
  return within(card)
    .getAllByRole<HTMLAnchorElement>('link')
    .filter((link) => link.getAttribute('href') === href);
}

describe('the contact channel actions name what they show', () => {
  it('gives the LinkedIn CTA an accessible name that contains its visible text literally', () => {
    const card = renderChannels();
    const links = channelLinks(card, social.linkedin);

    expect(links.length, 'the channels block carries one LinkedIn action').toBeGreaterThan(0);
    for (const link of links) {
      const visible = [...link.childNodes]
        .filter((node) => !(node instanceof HTMLElement && node.matches('[aria-hidden], .sr-only')))
        .map((node) => node.textContent)
        .join('')
        .trim();
      const name = [...link.childNodes]
        .filter((node) => !(node instanceof HTMLElement && node.matches('[aria-hidden]')))
        .map((node) => node.textContent)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      expect(link.getAttribute('aria-label'), 'the name comes from the content').toBeNull();
      expect(visible).toBe(contactCopy[SITE_LOCALE.en].channels.linkedinCta);
      expect(name, 'WCAG 2.5.3: the name starts with the literal visible text').toBe(
        `${contactCopy[SITE_LOCALE.en].channels.linkedinCta} ${contactCopy[SITE_LOCALE.en].channels.linkedinNewTabNote}`,
      );
    }
  });

  it('gives the GitHub link an accessible name that contains its visible words', () => {
    const card = renderChannels();
    const links = channelLinks(card, social.github);

    expect(links.length, 'the channels block carries one GitHub action').toBeGreaterThan(0);
    for (const link of links) {
      expect(link.textContent?.trim()).toBe(`${social.githubLabel}${ARROW_GLYPH}`);
      expect(link.getAttribute('aria-label')).toBe(GITHUB_NAME);
      expectLabelInName(link);
    }
  });
});
