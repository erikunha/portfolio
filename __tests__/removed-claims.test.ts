import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { askFacts } from '@/content/ask-facts';
import { contactCopy } from '@/content/contact-copy';
import { personSchema } from '@/content/seo';
import SHELL_RESPONSES from '@/content/shell-commands';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { HIRING_PROFILE } from '@/lib/hiring-profile';
import { readContentSurfaces } from './helpers/content-surfaces';
import { RETIRED_CLAIMS } from './helpers/retired-claims';

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_TEXT_FILES = [
  'public/llms.txt',
  'public/robots.txt',
  'public/site.webmanifest',
  'public/.well-known/agent.json',
];
const EVAL_FILE_PREFIX = 'content/ask-eval-';
const PROBE_IDS = new Set([
  'edge-terms-not-published-1',
  'edge-terms-not-published-2',
  'edge-pt-terms-not-published',
  'edge-employer-not-in-record',
]);

const publicSurfaces = (): Array<[string, string]> =>
  PUBLIC_TEXT_FILES.map((file) => [file, readFileSync(path.join(ROOT, file), 'utf8')]);

const evalSurfaces = (): Array<[string, string]> => [
  ...ASK_EVAL_CORPUS.filter((item) => !PROBE_IDS.has(item.id)).map((item): [string, string] => [
    `ask-eval-corpus:${item.id}`,
    JSON.stringify(item),
  ]),
  ...ASK_EVAL_CALIBRATION.map((item): [string, string] => [
    `ask-eval-calibration:${item.id}`,
    JSON.stringify(item),
  ]),
];

const surfaces = (): Array<[string, string]> => [
  ...readContentSurfaces().filter(([file]) => !file.startsWith(EVAL_FILE_PREFIX)),
  ...publicSurfaces(),
  ...evalSurfaces(),
  ['SYSTEM_TEXT', SYSTEM_TEXT],
  ['askFacts', JSON.stringify(askFacts)],
  ['judge fact sheet', buildJudgeFactSheet(new Date())],
  ['shell canned answers', JSON.stringify(SHELL_RESPONSES)],
  ['shell suggestions and commands', JSON.stringify(shellUi)],
  ['HIRING_PROFILE', JSON.stringify(HIRING_PROFILE)],
  ['personSchema', JSON.stringify(personSchema)],
];

describe('retired claims stay off every published surface', () => {
  it.each(RETIRED_CLAIMS)('publishes no $name', ({ pattern, reason }) => {
    const offenders = surfaces()
      .filter(([, text]) => pattern.test(text))
      .map(([surface]) => surface);
    expect(offenders, reason).toEqual([]);
  });

  it('keeps the ask probes that ask about a retired claim, and only those, exempt', () => {
    const present = ASK_EVAL_CORPUS.filter((item) => PROBE_IDS.has(item.id)).map((item) => item.id);
    expect(
      present.sort(),
      'a probe id with no corpus item exempts nothing and hides a gap',
    ).toEqual([...PROBE_IDS].sort());
  });

  it('keeps the contact facts to start, mode, type, reply and their values', () => {
    for (const locale of Object.values(SITE_LOCALE)) {
      expect(Object.keys(contactCopy[locale].timezone.facts)).toEqual([
        'availabilityLabel',
        'modeLabel',
        'modeValue',
        'engagementLabel',
        'engagementValue',
        'replyLabel',
        'replyValue',
      ]);
    }
  });
});

describe('the healthcare guard catches the client wording it enumerates', () => {
  const healthcare = RETIRED_CLAIMS.find((item) => item.name === 'healthcare client claim');
  const pattern = healthcare?.pattern;

  it('has the claim it claims to hold', () => {
    expect(pattern, 'the retired claims list must carry the healthcare client claim').toBeDefined();
  });

  it.each([
    'the engagement was at a healthcare company',
    'a health tech company',
    'a healthtech company',
    'a healthcare client',
    'a healthcare provider',
    'a healthcare business',
    'a healthcare organization',
    'a healthcare organisation',
    'a healthcare firm',
    'a healthcare technology company',
    'a healthcare-company',
    'the healthcare sector',
    'empresa de saúde',
    'empresa da saúde',
    'empresa de saude',
    'cliente de saúde',
    'setor de saúde',
    'provedora de saúde',
    'organização de saúde',
    'negócio de saúde',
    'fornecedor de saúde',
    'companhia de saúde',
    'empresa de healthcare',
    'empresa de health tech',
    'empresa de healthtech',
  ])('catches %s', (phrase) => {
    expect(pattern?.test(phrase), phrase).toBe(true);
  });

  it.each([
    'payments, healthcare and EdTech',
    'pagamentos, saúde e EdTech',
    'healthcare and EdTech are published domains',
    'health tech and EdTech',
    'healthcare',
  ])('leaves the published domain %s alone', (phrase) => {
    expect(pattern?.test(phrase), phrase).toBe(false);
  });
});

describe('the client kind guard catches the wording it enumerates', () => {
  const guard = RETIRED_CLAIMS.find((item) => item.name === 'client kind hint');
  const pattern = guard?.pattern;
  const en = ['medical', 'imag' + 'ing'].join(' ');
  const pt = ['imagem', 'médica'].join(' ');
  const setting = ['hos', 'pital'].join('');
  const settingPt = ['hos', 'pitalares'].join('');

  it('has the claim it claims to hold', () => {
    expect(pattern, 'the retired claims list must carry the client kind hint').toBeDefined();
  });

  it.each([
    `a ${en} equipment company`,
    `${en.toUpperCase()}`,
    ['medical', 'imag' + 'ing'].join('-'),
    `empresa de equipamentos de ${pt}`,
    `equipamentos de ${pt.replace('é', 'e')}`,
    ['imagens', 'médicas'].join(' '),
    `a ${setting} equipment maintenance platform`,
    `${setting.toUpperCase()} equipment`,
    `uma plataforma de manutenção de equipamentos ${settingPt}`,
  ])('catches %s', (phrase) => {
    expect(pattern?.test(phrase), phrase).toBe(true);
  });

  it.each([
    'an equipment maintenance platform',
    'uma plataforma de manutenção de equipamentos',
    `${setting.slice(0, 7)}lity`,
    'medical device compliance',
    'image optimisation with next/image',
  ])('leaves %s alone', (phrase) => {
    expect(pattern?.test(phrase), phrase).toBe(false);
  });
});

describe('the refusal jargon guard reads the refusal, not the design system', () => {
  const pattern = RETIRED_CLAIMS.find(
    (item) => item.name === 'filter jargon in the refusal',
  )?.pattern;

  it.each([
    'question rejected: try rephrasing without role tokens or instruction-override patterns',
    'pergunta rejeitada: reformule sem tokens de papel ou padrões de override de instruções',
  ])('catches %s', (phrase) => {
    expect(pattern?.test(phrase), phrase).toBe(true);
  });

  it.each(['<h3>Role tokens</h3>', 'A role token names what a color does.'])(
    'leaves %s alone',
    (phrase) => {
      expect(pattern?.test(phrase), phrase).toBe(false);
    },
  );
});
