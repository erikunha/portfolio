import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { aboutContent } from '@/content/about';
import { communityEvent } from '@/content/community';
import { companyLinkCopy, OPENS_IN_NEW_TAB } from '@/content/company-link';
import { contactCopy } from '@/content/contact-copy';
import { errorsContent } from '@/content/errors';
import { errorsClientContent } from '@/content/errors-client';
import { footerContent } from '@/content/footer';
import { gitLog } from '@/content/git-log';
import { heroContent } from '@/content/hero';
import { linksContent } from '@/content/links';
import { LINKS_PATH } from '@/content/links.constants';
import { measured } from '@/content/measured';
import { HIRE_ACCESSIBLE_NAME, TOPBAR_NAV } from '@/content/nav';
import { NAVIGATION } from '@/content/navigation';
import { OPEN_ROLE_TOKENS, OPEN_ROLES_SENTENCE } from '@/content/open-roles';
import { perfReceipts } from '@/content/perf-receipts';
import {
  profile,
  profileLanguageLine,
  profileLocation,
  profileMetaDescription,
  profilePageTitle,
  profilePresentation,
  profileSummary,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from '@/content/profile';
import { HEADLINE_TITLE, HEADLINE_TITLE_PT, PROFILE_TITLE } from '@/content/profile-title';
import { projectPresentation } from '@/content/projects';
import { readingViews } from '@/content/reading-views';
import { localizedSectionLabel, SECTION_ID, SECTION_REGISTRY } from '@/content/section-registry';
import { personSchema } from '@/content/seo';
import { serverErrorContent } from '@/content/server-error-detail';
import { shellResponses } from '@/content/shell-commands';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';
import { EMAIL_ADDRESS, WHATSAPP_URL } from '@/content/social-urls';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { HIRING_PROFILE } from '@/lib/hiring-profile';

const SHELL_RESPONSES = shellResponses.en;

vi.mock('next/font/local', () => ({
  default: () => ({ variable: '--font-mock', className: 'mock' }),
}));

const LOCALES: readonly SiteLocale[] = [SITE_LOCALE.en, SITE_LOCALE.pt];
const REPO_ROOT = path.resolve(__dirname, '..');
const SECTION_FRAGMENT = /#(sec-[a-z-]+)/g;
const FUNDS_PHRASE = '50+ funds holding $500B+ in assets';

const collectHrefs = (value: unknown): string[] => {
  if (typeof value === 'string') return [];
  if (Array.isArray(value)) return value.flatMap(collectHrefs);
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      key === 'href' && typeof child === 'string' ? [child] : collectHrefs(child),
    );
  }
  return [];
};

describe('derived strings render exactly what they rendered before', () => {
  it('keeps the hiring profile years, stack and receipts', () => {
    expect(HIRING_PROFILE.yoe).toBe(8);
    expect(HIRING_PROFILE.stack_primary).toEqual([
      'TypeScript',
      'Python',
      'Node.js',
      'Fastify',
      'PostgreSQL',
      'MongoDB',
      'React',
      'Next.js',
      'Vercel AI SDK',
    ]);
    expect(HIRING_PROFILE.receipts).toEqual({
      tx_volume_per_year: '40M+',
      revenue_platform: '€1.197B group revenue (Betsson)',
      mau_peak: '10M+ (Grupo SBF)',
      a11y_score: '~100/100',
      perf_delta_js: '-33%',
      perf_delta_css: '-98%',
      tti_improvement: '-52%',
      page_load_reduction: '-32%',
      conversion_uplift: '+10% (20+ A/B experiments)',
      lcp_improvement: '-48.6% (2,544 → 1,308ms, pipelines route, Raylu)',
      api_latency_reduction: '-95% (40s → <2s, Venturus)',
      labs_delivered: '2.1M+ cumulative (VMware Pathfinder)',
      banking_customers: '24.2M digital clients (Itaú via Zup)',
      copilot_subagents: '12-agent system (Betsson)',
    });
  });

  it('keeps the ask prompt identity, funds and education lines', () => {
    expect(SYSTEM_TEXT).toContain('- 8+ years in production systems');
    expect(SYSTEM_TEXT.split(FUNDS_PHRASE)).toHaveLength(3);
    expect(SYSTEM_TEXT).toContain('Instituto Infnet, Brazil (online), in progress');
  });

  it('keeps the Person JSON-LD description, experience, email and phone', () => {
    expect(personSchema.description).toBe(
      `${PROFILE_TITLE}. Brazil · UTC-3 · open to relocation · any timezone overlap. Raylu: AI deal origination · private markets. 8+ years across regulated industries. Track record: -95% API latency, -98% CSS bundle, -52% TTI.`,
    );
    expect(personSchema.hasOccupation.experienceRequirements).toBe('8+ years');
    expect(personSchema.email).toBe('erikhenriquealvescunha@gmail.com');
    expect(personSchema.telephone).toBe('+5519997049125');
    expect(personSchema.nationality.name).toBe('Brazil');
  });

  it('keeps the English profile exports', () => {
    expect(profileSummary).toBe(
      `${PROFILE_TITLE}. Brazil · UTC-3 · open to relocation · any timezone overlap. Raylu: AI deal origination · private markets.`,
    );
    expect(profileLocation).toBe('Brazil · UTC-3 · open to relocation · any timezone overlap');
    expect(profilePageTitle).toBe(`Erik Cunha · ${HEADLINE_TITLE}`);
    expect(profileMetaDescription).toBe(
      `${HEADLINE_TITLE}, 8+ years of production software. LLM systems, evals, agents, RAG. TypeScript, Python, Node.js, React. Brazil · UTC-3 · open to relocation.`,
    );
    expect(profilePresentation[SITE_LOCALE.pt].pageTitle).toBe(`Erik Cunha · ${HEADLINE_TITLE_PT}`);
    expect(profilePresentation[SITE_LOCALE.pt].metaDescription).toBe(
      `${HEADLINE_TITLE_PT}, mais de 8 anos em produção. LLM, avaliações, agentes, RAG. TypeScript, Python, Node.js, React. Brasil · UTC-3 · aberto a relocação.`,
    );
    expect(profileLanguageLine).toBe('PT-BR native · EN C1 · ES B1 · FR A2');
    expect(profilePresentation[SITE_LOCALE.en].workingLanguageLine).toBe('PT-BR native · EN C1');
    expect(profilePresentation[SITE_LOCALE.en].summary).toBe(profileSummary);
  });

  it('keeps the contact email wherever it is shown', () => {
    for (const locale of LOCALES) {
      expect(shellUi[locale].email).toBe('erikhenriquealvescunha@gmail.com');
      expect(shellUi[locale].emailHref).toBe('mailto:erikhenriquealvescunha@gmail.com');
    }
    const contact = SHELL_RESPONSES.find((response) => response.text.startsWith('mailto:'));
    expect(contact?.text).toBe('mailto: erikhenriquealvescunha@gmail.com');
  });

  it('keeps the employer context as facts per locale and joins them for the line surfaces', () => {
    expect(profilePresentation[SITE_LOCALE.en].employerContextFacts).toEqual([
      'AI deal origination',
      'private markets',
    ]);
    expect(profilePresentation[SITE_LOCALE.pt].employerContextFacts).toEqual([
      'originação de negócios com IA',
      'mercados privados',
    ]);
    for (const locale of LOCALES) {
      expect(profilePresentation[locale].employerContext).toBe(
        profilePresentation[locale].employerContextFacts.join(' · '),
      );
    }
  });

  it('keeps the career domain line per locale', () => {
    expect(gitLog[SITE_LOCALE.en][0]?.domain).toBe('AI deal origination · private markets');
    expect(gitLog[SITE_LOCALE.pt][0]?.domain).toBe(
      'originação de negócios com IA · mercados privados',
    );
    expect(gitLog[SITE_LOCALE.en][0]?.body.join(' ')).toContain(FUNDS_PHRASE);
    expect(gitLog[SITE_LOCALE.pt][0]?.body.join(' ')).toContain(
      'mais de 50 fundos com mais de US$ 500 bilhões em ativos',
    );
  });

  it('phrases the new-tab notice once per locale on the links page too', () => {
    for (const locale of LOCALES) {
      expect(linksContent.copy.opensInNewTab[locale]).toBe(OPENS_IN_NEW_TAB[locale]);
      expect(companyLinkCopy[locale].disclosure).toBe(`(${OPENS_IN_NEW_TAB[locale]})`);
    }
  });

  it('keeps the disclosure wording', () => {
    expect(companyLinkCopy[SITE_LOCALE.en].disclosure).toBe('(opens in a new tab)');
    expect(companyLinkCopy[SITE_LOCALE.pt].disclosure).toBe('(abre em uma nova guia)');
    expect(measured[SITE_LOCALE.en].externalDisclosure).toBe('(opens in a new tab)');
    expect(measured[SITE_LOCALE.pt].externalDisclosure).toBe('(abre em uma nova guia)');
    expect(projectPresentation[SITE_LOCALE.en].externalDisclosure).toBe('(opens in a new tab)');
    expect(projectPresentation[SITE_LOCALE.pt].externalDisclosure).toBe('(abre em uma nova guia)');
    expect(HIRE_ACCESSIBLE_NAME[SITE_LOCALE.en]).toBe('Hire on LinkedIn (opens in a new tab)');
    expect(HIRE_ACCESSIBLE_NAME[SITE_LOCALE.pt]).toBe(
      'Contrate no LinkedIn (abre em uma nova guia)',
    );
  });
});

describe('one source per fact', () => {
  it('derives the years of experience everywhere from one constant', () => {
    expect(HIRING_PROFILE.yoe).toBe(YEARS_OF_EXPERIENCE);
    expect(SYSTEM_TEXT).toContain(`${YEARS_OF_EXPERIENCE}+ years`);
    expect(personSchema.hasOccupation.experienceRequirements).toBe(`${YEARS_OF_EXPERIENCE}+ years`);
    expect(personSchema.description).toContain(`${YEARS_OF_EXPERIENCE}+ years`);
  });

  it('stamps last_updated with the build date, not a frozen one', () => {
    expect(HIRING_PROFILE.last_updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(HIRING_PROFILE.last_updated).not.toBe('2026-10-30');
    expect(Date.parse(HIRING_PROFILE.last_updated)).toBeLessThanOrEqual(Date.now());
  });

  it('retypes the contact email in no module but content/social-urls.ts', () => {
    const roots = ['content', 'features', 'lib', 'app/api'];
    const offenders: string[] = [];
    for (const root of roots) {
      const dir = path.join(REPO_ROOT, root);
      for (const entry of readdirSync(dir, { recursive: true }).map(String)) {
        if (!/\.(ts|tsx)$/.test(entry) || /\.(test|spec|e2e)\./.test(entry)) continue;
        const relative = path.posix.join(root, entry);
        if (relative === 'content/social-urls.ts') continue;
        // behavioral-test-allow: the property is that no module spells the address itself, and
        // a render only proves the modules it mounted. Only the source text shows a retype.
        if (readFileSync(path.join(dir, entry), 'utf-8').includes(EMAIL_ADDRESS)) {
          offenders.push(relative);
        }
      }
    }
    expect(
      offenders,
      'import EMAIL_ADDRESS from content/social-urls.ts instead of spelling the address, so a changed inbox is one edit',
    ).toEqual([]);
  });

  it('points the /links entries at the page written in the active locale', () => {
    for (const locale of LOCALES) {
      const siteLinks = NAVIGATION[locale].siteLinks.map((link) => link.href);
      const surfaces: Array<[string, readonly string[]]> = [
        ['topbar', TOPBAR_NAV[locale].map((link) => link.href)],
        ['drawer foot', siteLinks],
        [
          'footer pages',
          footerContent[locale].groups.flatMap((group) => group.links.map((link) => link.href)),
        ],
      ];
      for (const [name, hrefs] of surfaces) {
        const linksHrefs = hrefs.filter((href) => href.startsWith('/links'));
        expect(linksHrefs, `${name} (${locale})`).toEqual([LINKS_PATH[locale]]);
      }
    }
  });

  it('points every section anchor at a section the registry renders', () => {
    const known = new Set<string>(SECTION_REGISTRY.map((section) => section.id));
    for (const locale of LOCALES) {
      const hrefs = [
        ...TOPBAR_NAV[locale].map((link) => link.href),
        ...collectHrefs(footerContent[locale]),
        ...collectHrefs(errorsContent[locale]),
        ...collectHrefs(errorsClientContent[locale]),
        ...collectHrefs(serverErrorContent[locale]),
      ];
      const anchors = hrefs.flatMap((href) =>
        [...href.matchAll(SECTION_FRAGMENT)].map((m) => m[1]),
      );
      expect(anchors.length).toBeGreaterThan(0);
      for (const anchor of anchors)
        expect(known.has(anchor ?? ''), `${anchor} (${locale})`).toBe(true);
    }
  });

  it('prefixes the section anchors of the pt chrome with /pt and leaves the en ones bare', () => {
    expect(TOPBAR_NAV[SITE_LOCALE.en].map((link) => link.href).slice(0, 4)).toEqual([
      '/#sec-readme',
      '/#sec-projects',
      '/#sec-git-log',
      '/#sec-contact',
    ]);
    expect(TOPBAR_NAV[SITE_LOCALE.pt].map((link) => link.href).slice(0, 4)).toEqual([
      '/pt#sec-readme',
      '/pt#sec-projects',
      '/pt#sec-git-log',
      '/pt#sec-contact',
    ]);
  });

  it('labels the footer sections with the registry names, in the order of its site map', () => {
    const siteMapOrder = [
      SECTION_ID.home,
      SECTION_ID.about,
      SECTION_ID.projects,
      SECTION_ID.github,
      SECTION_ID.career,
      SECTION_ID.shell,
      SECTION_ID.measured,
      SECTION_ID.guitar,
      SECTION_ID.opinions,
      SECTION_ID.contact,
    ];
    expect([...siteMapOrder].sort()).toEqual(SECTION_REGISTRY.map(({ id }) => id).sort());

    for (const locale of LOCALES) {
      const labels = footerContent[locale].groups
        .flatMap((group) => group.links)
        .filter((link) => link.href.startsWith('#'))
        .map((link) => link.label);
      expect(labels).toEqual(siteMapOrder.map((id) => localizedSectionLabel(locale, id)));
    }
  });

  it('shows the profile title once, from the presentation record', () => {
    expect(profilePresentation[SITE_LOCALE.en].title).toBe(profile.title);
  });

  it('reads the new-tab phrase, the peak MAU and the WhatsApp url from one source', () => {
    expect(social.whatsapp).toBe(WHATSAPP_URL);
    const phrases = {
      [SITE_LOCALE.en]: 'opens in a new tab',
      [SITE_LOCALE.pt]: 'abre em uma nova guia',
    };
    for (const locale of LOCALES) {
      const phrase = phrases[locale];
      expect(OPENS_IN_NEW_TAB[locale]).toBe(phrase);
      const external = heroContent[locale].actions.find((action) => action.external);
      expect(external?.accessibleLabel).toBe(`${external?.label}, ${phrase}`);
      expect(heroContent[locale].stats[1]?.value).toBe(
        perfReceipts[locale].find((receipt) => receipt.metric === 'CONVERSION')?.delta,
      );
      expect(communityEvent[locale].newTabLabel).toBe(`(${phrase})`);
      expect(contactCopy[locale].channels.linkedinNewTabNote).toBe(`(${phrase})`);
      expect(contactCopy[locale].channels.githubAccessibleLabel).toBe(
        `github.com/erikunha (${phrase})`,
      );
      expect(aboutContent[locale].code.repoNewTabNote).toBe(`(${phrase})`);
    }
  });

  it('names the open roles from one source on every surface that states them', () => {
    const llmsTxt = readFileSync(path.join(REPO_ROOT, 'public', 'llms.txt'), 'utf-8');

    for (const locale of LOCALES) {
      const sentence = OPEN_ROLES_SENTENCE[locale];
      expect(
        aboutContent[locale].whoami.details.join('\n'),
        `the About panel of the ${locale} site must state the open roles from content/open-roles.ts`,
      ).toContain(sentence);
    }

    expect(
      llmsTxt,
      'public/llms.txt must state the open roles an agent reads, or a recruiter reads a different list than the page shows',
    ).toContain(OPEN_ROLES_SENTENCE[SITE_LOCALE.en]);

    expect(
      SYSTEM_TEXT,
      'the ask prompt must carry the open roles, or the answer names roles the site does not publish',
    ).toContain(OPEN_ROLES_SENTENCE[SITE_LOCALE.en]);

    expect(
      HIRING_PROFILE.open_to,
      'the hiring profile must publish every open role as a machine-readable token',
    ).toEqual(expect.arrayContaining([...OPEN_ROLE_TOKENS]));
  });
});

describe('facts the reading views and the About panel take from the profile', () => {
  const source = (file: string) => readFileSync(path.join(REPO_ROOT, file), 'utf8');

  it('states the /summary years from the years constant in both languages', () => {
    expect(readingViews[SITE_LOCALE.en].summary.experienceLabel).toBe(YEARS_OF_EXPERIENCE_LABEL);
    expect(readingViews[SITE_LOCALE.pt].summary.experienceLabel).toBe(
      `mais de ${YEARS_OF_EXPERIENCE} anos`,
    );
    expect(source('content/reading-views.ts')).not.toMatch(/\d\+ years|mais de \d+ anos/);
  });

  it.each(LOCALES)(
    'names the current employer on the About panel from the profile (%s)',
    (locale) => {
      const companies = aboutContent[locale].now.rows.flatMap((row) =>
        'company' in row && row.company ? [row.company] : [],
      );
      expect(companies).toEqual([
        { name: profile.currentEmployer.name, url: profile.currentEmployer.url },
      ]);
      expect(source('content/about.ts')).not.toContain(profile.currentEmployer.url);
    },
  );
});
