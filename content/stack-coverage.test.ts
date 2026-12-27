import { describe, expect, it } from 'vitest';
import { aboutContent } from '@/content/about';
import { profileStack } from '@/content/profile';
import { personSchema, SITE_KEYWORDS } from '@/content/seo';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { HIRING_PROFILE } from '@/lib/hiring-profile';

type StackSurface = {
  name: string;
  items: readonly string[];
  omitted: Readonly<Record<string, string>>;
};

const ALIASES: Readonly<Record<string, readonly string[]>> = {
  'LLM Systems': ['LLM Engineering', 'LLM Systems and Evaluation'],
  Evals: ['LLM Evaluation', 'AI Evaluation', 'LLM Systems and Evaluation'],
  Agents: ['Agent Orchestration'],
  RAG: ['Retrieval-Augmented Generation (RAG)', 'RAG (personal projects)'],
  PostgreSQL: ['Postgres'],
  MongoDB: ['Mongo'],
  React: ['React 19'],
  'Next.js': ['Next.js App Router'],
};

const SPELLED_AS: Readonly<Record<string, string>> = {
  FCM: 'Firebase Cloud Messaging',
  RTL: 'React Testing Library',
  'LIGHTHOUSE CI': 'Lighthouse',
  MONGO: 'MongoDB',
  STENCIL: 'StencilJS',
  'SEO TÉCNICO': 'technical SEO',
};

const NOT_IN_PROMPT: Readonly<Record<string, string>> = {
  RESEND: 'mail provider of this site',
  ARGOS: 'repository tool',
  BIOME: 'repository tool',
  SINON: 'test tool not named in the record',
  PNPM: 'repository tool',
  COMMITLINT: 'repository tool',
  GITLEAKS: 'repository tool',
  SEMGREP: 'repository tool',
  CODEQL: 'repository tool',
};

const OVERVIEW_LINE_START = 'Overview stack, by area';
const SCOPE_GROUP_SEPARATOR = '; ';
const SCOPE_LABEL = /^[^:]*: /;

function overviewStackNames(): string[] {
  const line = SYSTEM_TEXT.split('\n').find((entry) => entry.startsWith(OVERVIEW_LINE_START));
  if (!line) throw new Error('the system prompt has no overview stack line');
  const areas = line.slice(line.indexOf('): ') + 3).matchAll(/\(([^)]*)\)/g);
  return [...areas].flatMap(([, groups = '']) =>
    groups
      .split(SCOPE_GROUP_SEPARATOR)
      .flatMap((group) => group.replace(SCOPE_LABEL, '').split(', ')),
  );
}

const aboutItems = (locale: SiteLocale) =>
  aboutContent[locale].stack.groups.flatMap((group) => group.items);

const SURFACES: readonly StackSurface[] = [
  {
    name: 'erik.json',
    items: [
      ...HIRING_PROFILE.stack_primary,
      ...HIRING_PROFILE.stack_secondary,
      ...HIRING_PROFILE.domains,
    ],
    omitted: {},
  },
  { name: 'JSON-LD knowsAbout', items: personSchema.knowsAbout, omitted: {} },
  {
    name: 'JSON-LD occupation skills',
    items: personSchema.hasOccupation.skills.split(', '),
    omitted: {},
  },
  { name: 'site keywords', items: SITE_KEYWORDS, omitted: {} },
  {
    name: 'About panel',
    items: aboutItems(SITE_LOCALE.en),
    omitted: { 'LLM Systems': 'it is the label of the AI/LLM group' },
  },
  { name: 'assistant overview stack', items: overviewStackNames(), omitted: {} },
];

function missingFrom(surface: StackSurface): string[] {
  const listed = new Set(surface.items.map((item) => item.toLowerCase()));
  return profileStack.all.filter((item) =>
    [item, ...(ALIASES[item] ?? [])].every((spelling) => !listed.has(spelling.toLowerCase())),
  );
}

function promptNames(term: string): boolean {
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, 'iu').test(SYSTEM_TEXT);
}

describe('technology lists cover the profile stack', () => {
  it.each(SURFACES)('each full list carries the core stack ($name)', (surface) => {
    expect(
      missingFrom(surface).filter((item) => !(item in surface.omitted)),
      `${surface.name} must list these or declare why not`,
    ).toEqual([]);
  });

  it('names every declared omission that is real', () => {
    const unreal = SURFACES.flatMap((surface) => {
      const missing = missingFrom(surface);
      return Object.keys(surface.omitted)
        .filter((item) => !missing.includes(item))
        .map((item) => `${surface.name}: ${item}`);
    });
    expect(unreal).toEqual([]);
  });
});

describe('the About panel names nothing the assistant cannot confirm', () => {
  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'the assistant names every About item (%s)',
    (locale) => {
      const unknown = aboutItems(locale).filter(
        (item) => !(item in NOT_IN_PROMPT) && !promptNames(SPELLED_AS[item] ?? item),
      );
      expect(unknown).toEqual([]);
    },
  );
});
