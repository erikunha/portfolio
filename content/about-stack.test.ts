import { describe, expect, it } from 'vitest';
import { aboutContent } from './about';
import { SITE_LOCALE } from './site-locale';

const LOCALES = Object.values(SITE_LOCALE);

const REMOVED_ITEMS = [
  'CHART.JS',
  'FULLCALENDAR',
  'BRYNTUM',
  'GOOGLE MAPS API',
  'GOOGLE ANALYTICS',
  'GOOGLE OPTIMIZE',
  'REDUX SAGA',
  'LERNA',
  'YARN WORKSPACES',
  'FASTLANE',
  'SQLITE',
  'COPILOT',
  'CLAUDE',
  'CODEX',
  'ANTHROPIC',
  'OPENAI',
  'GOOGLE AI',
  'VERTEX AI',
  'DRIZZLE',
  'CODEPIPELINE',
  'CODEBUILD',
  'GUARDRAILS',
];

const REMOVED_GROUPS = [
  'INTEGRATIONS',
  'INTEGRAÇÕES',
  'LANG_DATA',
  'LING_DADOS',
  'TOOLING',
  'EARLIER',
  'ANTES',
  'CORE',
  'NÚCLEO',
];

const GROUP_ORDER: Record<(typeof LOCALES)[number], string[]> = {
  en: [
    'AI/LLM',
    'AGENTIC',
    'LANGUAGES',
    'FRONTEND',
    'ANGULAR',
    'UI_KIT',
    'WEB_PLATFORM',
    'BACKEND',
    'DATA',
    'QUALITY',
    'CLOUD',
    'CI_CD',
  ],
  pt: [
    'IA/LLM',
    'AGÊNTICO',
    'LINGUAGENS',
    'FRONTEND',
    'ANGULAR',
    'KIT_UI',
    'PLATAFORMA_WEB',
    'BACKEND',
    'DADOS',
    'QUALIDADE',
    'NUVEM',
    'CI_CD',
  ],
};

const AGENTIC_ITEMS = ['TEMPORAL', 'LANGCHAIN', 'LANGGRAPH', 'LANGSMITH', 'LANGFUSE'];

const SAME_IN_BOTH_LANGUAGES = new Set(['FRONTEND', 'BACKEND', 'ANGULAR', 'CI_CD']);

describe.each(LOCALES)('about stack groups (%s)', (locale) => {
  const { groups } = aboutContent[locale].stack;
  const allItems = groups.flatMap((group) => group.items);

  it('lists no removed item', () => {
    expect(allItems.filter((item) => REMOVED_ITEMS.includes(item))).toEqual([]);
  });

  it('has no removed group', () => {
    expect(
      groups.map((group) => group.label).filter((label) => REMOVED_GROUPS.includes(label)),
    ).toEqual([]);
  });

  it('has no empty group and no item listed twice', () => {
    for (const group of groups) {
      expect(group.items.length, `group ${group.label} is empty`).toBeGreaterThan(0);
    }
    expect(allItems.filter((item, index) => allItems.indexOf(item) !== index)).toEqual([]);
  });

  it('lists the groups in the owner order', () => {
    expect(groups.map((group) => group.label)).toEqual(GROUP_ORDER[locale]);
  });

  it('keeps Stencil and micro-frontends out of ANGULAR', () => {
    const angular = groups.find((group) => group.items.includes('NGRX'));
    expect(angular?.items).toEqual([
      'ANGULAR',
      'NGRX',
      'RXJS',
      'NX',
      'ANGULAR ELEMENTS',
      'PRIMENG',
    ]);
    const platform = groups.find((group) => group.items.includes('SSR'));
    expect(platform?.items).toEqual(expect.arrayContaining(['STENCIL', 'MICRO-FRONTENDS']));
  });

  it('lists the languages, the frameworks that once sat in EARLIER and the AI/LLM chips', () => {
    const byItem = (item: string) => groups.find((group) => group.items.includes(item));
    expect(byItem('TYPESCRIPT')?.items).toEqual([
      'TYPESCRIPT',
      'JAVASCRIPT',
      'PYTHON',
      'NODE.JS',
      'HTML',
      'CSS',
      'SCSS',
      'BASH',
    ]);
    expect(byItem('REACT NATIVE')?.items).toContain('REACT');
    expect(byItem('KARMA')?.items).toContain('PLAYWRIGHT');
    expect(byItem('ZOD')?.items).toContain('FASTIFY');
    expect(byItem('LLM SYSTEMS')?.items).toEqual([
      'LLM SYSTEMS',
      'EVALS',
      'AGENTS',
      'RAG',
      'MCP',
      'AI SDK',
      'AI GATEWAY',
      'OPENTELEMETRY',
    ]);
  });

  it('lists the agent tooling in one group, in order', () => {
    const agentic = groups.find((group) => group.items.includes('TEMPORAL'));
    expect(agentic?.items).toEqual(AGENTIC_ITEMS);
  });

  it('keeps Storybook with the UI kit, not in a tooling bucket', () => {
    const group = groups.find((entry) => entry.items.includes('STORYBOOK'));
    expect(group?.items).toContain('TAILWIND');
  });

  it('re-homes the languages that lived in the removed language and data group', () => {
    for (const item of [
      'TYPESCRIPT',
      'JAVASCRIPT',
      'PYTHON',
      'HTML',
      'CSS',
      'SCSS',
      'POSTGRES',
      'MONGO',
      'REDIS',
    ]) {
      expect(allItems, `${item} lost its group`).toContain(item);
    }
  });
});

describe('about stack group labels', () => {
  it('has the same number of groups in both languages, in the same order of items', () => {
    const en = aboutContent[SITE_LOCALE.en].stack.groups;
    const pt = aboutContent[SITE_LOCALE.pt].stack.groups;
    expect(pt.map((group) => group.items)).toEqual(en.map((group) => group.items));
  });

  it('translates each pt label unless the term is the same in both languages', () => {
    const en = aboutContent[SITE_LOCALE.en].stack.groups;
    const pt = aboutContent[SITE_LOCALE.pt].stack.groups;
    en.forEach((group, index) => {
      const ptLabel = pt[index]?.label;
      if (SAME_IN_BOTH_LANGUAGES.has(group.label)) {
        expect(ptLabel).toBe(group.label);
        return;
      }
      expect(ptLabel, `pt label for ${group.label} is the en text`).not.toBe(group.label);
    });
  });
});
