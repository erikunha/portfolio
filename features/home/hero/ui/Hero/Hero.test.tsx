import { getAllByRole, getAllByText, getByRole } from '@testing-library/dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { heroContent, heroTagline } from '@/content/hero';
import { profile } from '@/content/profile';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { Hero } from './Hero';

const getDOM = (locale: SiteLocale = SITE_LOCALE.en) =>
  document.adoptNode(
    new DOMParser().parseFromString(
      renderToStaticMarkup(createElement(Hero, { locale })),
      'text/html',
    ).body,
  );

describe('Hero identity and static actions', () => {
  it('exposes visible identity headings and approved title in each CSS variant', () => {
    const doc = getDOM();
    for (const hero of doc.querySelectorAll(
      '[data-testid="hero-desktop"], [data-testid="hero-mobile"]',
    )) {
      const name = getByRole(hero as HTMLElement, 'heading', {
        name: profile.displayName,
        level: 1,
      });
      expect(name?.textContent).toBe(profile.displayName);
      expect(name?.hasAttribute('aria-hidden')).toBe(false);
      expect(name?.classList.contains('sr-only')).toBe(false);
      expect(name?.getAttribute('role') ?? 'heading').toBe('heading');
      const title = hero.querySelector('.hero-stack');
      expect(title?.textContent).toBe(heroTagline(SITE_LOCALE.en));
      expect(title?.closest('[aria-hidden="true"], [aria-live], [role="status"]')).toBeNull();
      expect(hero.textContent).toContain(
        'TypeScript, Python, Node.js, PostgreSQL, MongoDB, React, Next.js, Angular, AWS · LLM Systems, Evals, Agents, RAG, LangChain, LangGraph, LangSmith',
      );
      expect(hero.textContent).toContain('Brazil');
      expect(hero.textContent).toContain('UTC-3 · open to relocation');
      expect(hero.textContent).not.toContain('any timezone overlap');
      expect(hero.textContent).toContain('Raylu');
      expect(hero.textContent).toContain('AI deal origination');
      expect(hero.textContent).toContain('private markets');
      expect(hero.textContent).toContain('LANG: PT-BR native · EN C1');
    }
    expect(getAllByRole(doc, 'heading', { name: profile.displayName, level: 1 })).toHaveLength(2);
    expect(doc.querySelector('h1.sr-only')).toBeNull();
  });

  it('links the current employer to its company site in each variant', () => {
    const doc = getDOM();
    const variants = doc.querySelectorAll(
      '[data-testid="hero-desktop"], [data-testid="hero-mobile"]',
    );
    expect(variants).toHaveLength(2);
    for (const hero of variants) {
      const link = getByRole(hero as HTMLElement, 'link', { name: /Raylu/ });
      expect(link?.getAttribute('href')).toBe(profile.currentEmployer.url);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link?.textContent).toContain(profile.currentEmployer.name);
      expect(link?.textContent).toContain('(opens in a new tab)');
    }
  });

  it('keeps exactly one h1 in the DOM and a level-1 heading in each variant', () => {
    const doc = getDOM();
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    const names = getAllByRole(doc, 'heading', { name: profile.displayName });
    expect(names).toHaveLength(2);
    for (const name of names) {
      const level = name.tagName === 'H1' ? '1' : name.getAttribute('aria-level');
      expect(level).toBe('1');
    }
  });

  it('renders hiring, GitHub, text CV and summary links without a JavaScript gate', () => {
    const doc = getDOM();
    for (const actions of doc.querySelectorAll('[data-testid="hero-ctas"]')) {
      expect(
        [...getAllByRole(actions as HTMLElement, 'link')].map((link) => link.getAttribute('href')),
      ).toEqual([
        'https://www.linkedin.com/in/erikunha/',
        'https://github.com/erikunha',
        '/cv',
        '/summary',
      ]);
      for (const link of getAllByRole(actions as HTMLElement, 'link').filter(
        (link) => link.getAttribute('target') === '_blank',
      )) {
        expect(link.getAttribute('rel')).toContain('noopener');
        expect(link.getAttribute('aria-label')).toContain('opens in a new tab');
      }
    }
    expect(doc.querySelectorAll('[data-testid="hero-ctas"]')).toHaveLength(2);
  });

  it('shows the four r106 impact statistics in both responsive variants', () => {
    const stats = getAllByRole(getDOM(), 'region', {
      name: heroContent[SITE_LOCALE.en].statsLabel,
    });
    expect(stats).toHaveLength(2);
    for (const group of stats) {
      expect([...getAllByRole(group, 'definition')].map((value) => value.textContent)).toEqual([
        '−49%',
        '+10%',
        '40s → <2s',
        '0.85',
      ]);
      expect(
        [...getAllByRole(group, 'term')].map((label) =>
          label.textContent?.replaceAll('\u00a0', ' '),
        ),
      ).toEqual([
        'page load (LCP) on a data-platform migration, 2.5 s to 1.3 s',
        'e-commerce conversion, 20+ A/B tests',
        'API response time, −95%',
        'minimum LLM judge agreement with labels, 41 cases',
      ]);
    }
  });

  it('serves the mobile boot log as three lines and no blank filler', () => {
    const mobile = getDOM().querySelector('[data-testid="hero-mobile"]');
    const lines = mobile?.querySelectorAll('[data-testid="boot-line"]');
    expect(
      lines,
      'r106 mobile boot shows the sequence, the command and the matrix output',
    ).toHaveLength(3);
    expect([...(lines ?? [])].map((line) => line.textContent?.trim())).toEqual([
      '[SYSTEM BOOT SEQUENCE INITIATED]',
      'erik@portfolio:~$',
      '>',
    ]);
  });

  it('hides only the CV action on the wide layout', () => {
    const doc = getDOM();
    for (const actions of doc.querySelectorAll('[data-testid="hero-ctas"]')) {
      const links = [...getAllByRole(actions as HTMLElement, 'link')];
      const hidden = links
        .filter((link) => link.classList.contains('lg:hidden'))
        .map((link) => link.textContent?.trim());
      expect(hidden, 'the wide hero shows GITHUB and 30S_SUMMARY next to the hire CTA').toEqual([
        'VIEW_CV',
      ]);
    }
  });
});

describe.each([SITE_LOCALE.en, SITE_LOCALE.pt])('Hero hire label in %s', (locale) => {
  it('offers a line break after each underscore, holds the arrow to the last word and keeps the name', () => {
    const page = getDOM(locale);
    const { label, accessibleLabel } = heroContent[locale].hire;
    const links = getAllByRole(page, 'link', { name: accessibleLabel });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.textContent).toContain('LINKEDIN\u00a0↗');
      expect(link.textContent?.replaceAll('\u00a0', ' ')).toBe(label);
      expect(link.innerHTML.split('<wbr>')).toHaveLength(label.split('_').length);
    }
  });
});

describe('Hero on the Portuguese page', () => {
  const ptDoc = () =>
    document.adoptNode(
      new DOMParser().parseFromString(
        renderToStaticMarkup(createElement(Hero, { locale: SITE_LOCALE.pt })),
        'text/html',
      ).body,
    );

  it('discloses the employer link in Portuguese, never English', () => {
    for (const link of getAllByRole(ptDoc(), 'link', { name: /Raylu/ })) {
      expect(link.textContent).toContain('(abre em uma nova guia)');
      expect(link.textContent).not.toContain('opens in a new tab');
    }
  });

  it('shortens the hero availability to the relocation fact and keeps the full line elsewhere', async () => {
    const { heroAvailability } = await import('@/content/hero');
    const { profilePresentation } = await import('@/content/profile');
    const availability = getAllByText(ptDoc(), 'UTC-3 · aberto a relocação')[0];
    expect(availability?.textContent?.trim()).toBe('UTC-3 · aberto a relocação');
    expect(heroAvailability(SITE_LOCALE.pt)).toBe('aberto a relocação');
    expect(profilePresentation[SITE_LOCALE.pt].availability).toBe(
      'aberto a relocação · qualquer sobreposição de fuso',
    );
  });

  it('labels the employer AGORA:', async () => {
    const { heroContent } = await import('@/content/hero');
    expect(heroContent[SITE_LOCALE.pt].employerLabel).toBe('AGORA:');
    expect(heroContent[SITE_LOCALE.en].employerLabel).toBe('NOW:');
  });
});

describe('Hero owner decisions', () => {
  it('shows no availability chip', () => {
    const html = renderToStaticMarkup(createElement(Hero, { locale: SITE_LOCALE.en }));
    expect(html, 'owner decision: the hero carries no availability chip').not.toMatch(
      /hero-availability/,
    );
  });
});

describe('Hero copy discipline', () => {
  it('groups the metadata into four facts of unbreakable items and draws no separator in the markup', () => {
    const doc = getDOM();
    const contexts = doc.querySelectorAll('.hero-context');
    expect(contexts).toHaveLength(2);
    for (const context of contexts) {
      const facts = [...context.querySelectorAll(':scope > .hero-context-fact')];
      expect(
        facts.map((fact) => fact.getAttribute('class')),
        'the metadata block groups its copy into the location, employer, domain and language facts',
      ).toEqual([
        'hero-context-fact hero-context-fact--location',
        'hero-context-fact hero-context-fact--employer',
        'hero-context-fact hero-context-fact--domain',
        'hero-context-fact hero-context-fact--language',
      ]);
      expect(
        facts.map((fact) => fact.querySelectorAll(':scope > .hero-context-item').length),
        'every fact holds its pairs as items: a separator is drawn by CSS before an item, so a wrapped line never ends on one',
      ).toEqual([2, 1, 2, 1]);
      expect(
        context.querySelector('.hero-context-separator'),
        'a separator span in the markup can wrap to the end of a line',
      ).toBeNull();
      const [location, , domain] = facts;
      expect(
        [...(location?.querySelectorAll('.hero-context-item') ?? [])].map((item) =>
          item.textContent?.trim(),
        ),
      ).toEqual(['LOC: Brazil', 'UTC-3 · open to relocation']);
      expect(
        [...(domain?.querySelectorAll('.hero-context-item') ?? [])].map((item) =>
          item.textContent?.trim(),
        ),
      ).toEqual(['AI deal origination', 'private markets']);
      expect(
        context.textContent,
        'copy and assistive technology still read a space between items',
      ).toContain('LOC: Brazil UTC-3 · open to relocation');
    }
  });

  it('renders CTA labels and meta prefixes from content/hero', async () => {
    const { heroContent } = await import('@/content/hero');
    const html = renderToStaticMarkup(createElement(Hero, { locale: SITE_LOCALE.en }));
    const withoutBreakHints = html.replaceAll('<wbr/>', '').replaceAll('\u00a0', ' ');
    expect(withoutBreakHints).toContain(heroContent[SITE_LOCALE.en].hire.label);
    for (const action of heroContent[SITE_LOCALE.en].actions) expect(html).toContain(action.label);
    expect(html).toContain(heroContent[SITE_LOCALE.en].locationLabel);
    expect(html).toContain(heroContent[SITE_LOCALE.en].employerLabel);
  });

  it('validates the isolated client hero copy', async () => {
    const { HeroClientContentSchema } = await import('@/content/schemas');
    const { heroClientContent } = await import('@/content/hero-client');
    for (const locale of Object.values(SITE_LOCALE)) {
      expect(HeroClientContentSchema.safeParse(heroClientContent[locale]).success).toBe(true);
    }
  });
});
