import { render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { profile, profilePresentation } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { preloadCities } from '../ContactTimezone/ContactTimezone.cities.fake';
import { ContactSection } from './ContactSection';

beforeEach(preloadCities);

function serverPanel(): HTMLElement {
  const host = document.createElement('div');
  document.createDocumentFragment().append(host);
  host.innerHTML = renderToStaticMarkup(<ContactSection locale={SITE_LOCALE.en} />);
  return host;
}

describe('ContactSection', () => {
  it('renders a channels block with its own heading and every way to reach Erik', () => {
    const host = serverPanel();
    const { channels } = contactCopy[SITE_LOCALE.en];
    const block = within(host).getByRole('region', { name: channels.title });
    expect(block.closest('.contact-main')).not.toBeNull();
    const card = within(block);
    const heading = card.getByRole('heading', { level: 3, name: channels.title });
    expect(block).toHaveAttribute('aria-labelledby', heading.id);
    const email = card.getByRole('link', {
      name: (name) => name.replaceAll(' ', '') === social.email,
    });
    expect(email).toHaveAttribute('href', `mailto:${social.email}`);
    expect(email.textContent).toBe(social.email);
    const linkedin = card.getByRole('link', { name: /linkedin/i });
    expect(linkedin.textContent).toContain(channels.linkedinCta);
    expect(linkedin).toHaveAttribute('href', social.linkedin);
    const github = card.getByRole('link', { name: channels.githubAccessibleLabel });
    expect(github).toHaveAttribute('href', social.github);
    expect(github.textContent).toContain(social.githubLabel);
  });

  it('gives the linkedin row a real outbound link', () => {
    const cta = within(serverPanel()).getByRole('link', { name: /linkedin/i });
    expect(cta?.getAttribute('href')).toBe(social.linkedin);
    expect(cta?.getAttribute('target')).toBe('_blank');
    expect(cta?.getAttribute('rel')).toContain('noopener');
  });

  it('keeps a copy control next to the address', async () => {
    render(<ContactSection locale={SITE_LOCALE.en} />);
    const copy = screen.getByRole('button', {
      name: contactCopy[SITE_LOCALE.en].section.copyEmail,
    });
    expect(copy).toBeTruthy();
    await screen.findByRole('button', { name: contactCopy[SITE_LOCALE.en].form.submit });
    await screen.findByRole('combobox', {
      name: contactCopy[SITE_LOCALE.en].timezone.search.label,
    });
  });
});

describe('ContactSection timezone panel first paint', () => {
  const { facts } = contactCopy[SITE_LOCALE.en].timezone;

  const factValue = (host: HTMLElement, label: string) => {
    const term = within(host)
      .getAllByRole('term')
      .find((item) => item.textContent === label);
    return term?.parentElement && within(term.parentElement).getByRole('definition').textContent;
  };

  it('puts the panel in the right column beside the form column', () => {
    const host = serverPanel();

    expect(host.querySelector('.contact-layout > .contact-main')).not.toBeNull();
    const panel = within(host).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].timezone.title,
    });
    expect(panel.matches('.contact-layout > .contact-timezone')).toBe(true);
    expect(within(panel).getByRole('status')).toHaveTextContent(
      contactCopy[SITE_LOCALE.en].timezone.loading,
    );
  });

  it('titles the panel with the timezone heading, not the channels heading', () => {
    const panel = within(serverPanel()).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].timezone.title,
    });
    const heading = within(panel).getByRole('heading', { level: 3 });

    expect(heading?.textContent).toBe(contactCopy[SITE_LOCALE.en].timezone.title);
    expect(heading?.textContent).not.toBe(contactCopy[SITE_LOCALE.en].channels.title);
    expect(panel?.getAttribute('aria-labelledby')).toBe(heading?.id);
  });

  it('draws the whole map dim with Erik pinned and no clock ticking', () => {
    const host = serverPanel();

    expect(
      host.querySelector('[data-testid="ctz-land-dim"]')?.getAttribute('d')?.length,
    ).toBeGreaterThan(0);
    expect(host.querySelector('[data-testid="ctz-land-lit"]')?.getAttribute('d')).toBe('');
    expect(host.querySelector('[data-testid="ctz-pin-erik"]')).not.toBeNull();
    expect(host.querySelector('[data-testid^="ctz-clock"]')).toBeNull();
    expect(host.querySelector('[data-testid="ctz-pin-you"]')).toBeNull();
    expect(host.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('states the facts from content and invents nothing', () => {
    const host = serverPanel();

    expect(factValue(host, facts.availabilityLabel)).toBe(profile.availability);
    expect(factValue(host, facts.modeLabel)).toBe(facts.modeValue);
    expect(factValue(host, facts.engagementLabel)).toBe(facts.engagementValue);
    expect(factValue(host, facts.replyLabel)).toBe(facts.replyValue);
    expect(factValue(host, contactCopy[SITE_LOCALE.en].channels.languagesLabel)).toBe(
      profilePresentation[SITE_LOCALE.en].languagesLine,
    );
    expect(host.textContent).not.toMatch(/NaN|undefined|\{\w+\}/);
  });

  it('lists five facts and drops the timezone fact the clocks already state', () => {
    const host = serverPanel();
    const channels = within(host).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].channels.title,
    });
    const labels = within(host)
      .getAllByRole('term')
      .filter((term) => term.closest('.contact-main') && !channels.contains(term))
      .map((term) => term.textContent);

    expect(labels).toEqual([
      facts.availabilityLabel,
      facts.modeLabel,
      facts.engagementLabel,
      facts.replyLabel,
      contactCopy[SITE_LOCALE.en].channels.languagesLabel,
    ]);
    expect(serverPanel().textContent).not.toContain(profile.timezone);
  });

  it('keeps the email, copy control, LinkedIn and GitHub out of the timezone panel', () => {
    const panel = within(serverPanel()).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].timezone.title,
    });

    expect(within(panel).queryAllByRole('link')).toHaveLength(0);
    expect(
      within(panel).queryByRole('button', { name: contactCopy[SITE_LOCALE.en].section.copyEmail }),
    ).toBeNull();
    expect(within(panel).queryAllByRole('term')).toHaveLength(0);
    expect(within(panel).queryAllByRole('definition')).toHaveLength(0);
  });

  it('orders the source form, channels, facts, panel so the stack reads as it looks', () => {
    const host = serverPanel();
    const form = host.querySelector('.contact-main > :first-child') as Element;
    const channels = within(host).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].channels.title,
    });
    const factList = host.querySelector('.contact-facts') as Element;
    const panel = within(host).getByRole('region', {
      name: contactCopy[SITE_LOCALE.en].timezone.title,
    });
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;

    expect(form.contains(channels), 'the form region does not wrap the channels block').toBe(false);
    expect(form.compareDocumentPosition(channels) & FOLLOWING).toBe(FOLLOWING);
    expect(channels.compareDocumentPosition(factList) & FOLLOWING).toBe(FOLLOWING);
    expect(factList.compareDocumentPosition(panel) & FOLLOWING).toBe(FOLLOWING);
  });

  it('adds no footer element: the site footer stays the only one on the page', () => {
    expect(
      serverPanel().querySelectorAll('footer'),
      'a second <footer> makes page.locator("footer") ambiguous in the footer specs',
    ).toHaveLength(0);
  });

  it('gives every id once', () => {
    const ids = [...serverPanel().querySelectorAll('[id]')].map((node) => node.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe.each(Object.values(SITE_LOCALE))('ContactSection without JavaScript (%s)', (locale) => {
  const { section, timezone } = contactCopy[locale];
  const markup = renderToStaticMarkup(<ContactSection locale={locale} />);

  it('says the form needs JavaScript and offers a mailto, inside a noscript element', () => {
    const [, inside = ''] = /<noscript>([\s\S]*?)<\/noscript>/.exec(markup) ?? [];

    expect(inside).toContain(section.noscript);
    expect(markup.split(section.noscript)).toHaveLength(2);
    expect(inside).toContain(`href="mailto:${section.email}"`);
  });

  it('puts that hint in the form column, right after the form', () => {
    const host = document.createElement('div');
    host.innerHTML = markup;
    const main = host.querySelector('.contact-main');

    expect(main?.querySelector('noscript')).not.toBeNull();
    expect(main?.children[0]?.tagName).not.toBe('NOSCRIPT');
  });

  it('labels the timezone panel as loading before the live panel mounts', () => {
    const host = document.createElement('div');
    document.createDocumentFragment().append(host);
    host.innerHTML = markup;
    const panel = within(host).getByRole('region', { name: timezone.title });
    const label = within(panel).getByRole('status');

    expect(label?.textContent).toBe(timezone.loading);
    expect(label?.getAttribute('role')).toBe('status');
  });

  it('marks the panel with its locale so the reserved height follows the copy', () => {
    const host = document.createElement('div');
    document.createDocumentFragment().append(host);
    host.innerHTML = markup;

    const panel = within(host).getByRole('region', { name: timezone.title });
    expect(panel).toHaveAttribute('data-locale', locale);
  });
});
