import { z } from 'zod';
import { askCostStat, askEvalFigures, MIGRATION_CI_EVAL_RUN } from './ask-eval-runs';
import { companyLinkCopy } from './company-link';
import { type Project, ProjectSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

const PROJECT_COUNT = 5;

export const projectPresentation: Record<
  SiteLocale,
  { command: string; mobileCommand: string; permissions: string; externalDisclosure: string }
> = {
  [SITE_LOCALE.en]: {
    command: 'LS -LA ./PROJECTS',
    mobileCommand: 'LS -LA ~/PROJECTS',
    permissions: 'drwxr-xr-x',
    externalDisclosure: companyLinkCopy[SITE_LOCALE.en].disclosure,
  },
  [SITE_LOCALE.pt]: {
    command: 'LS -LA ./PROJETOS',
    mobileCommand: 'LS -LA ~/PROJETOS',
    permissions: 'drwxr-xr-x',
    externalDisclosure: companyLinkCopy[SITE_LOCALE.pt].disclosure,
  },
};

const shippedProjects = (locale: SiteLocale): z.input<typeof ProjectSchema>[] => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      name: 'REACT_GOOGLE_MAPS_API',
      company: 'React Google Maps API',
      kind: 'oss',
      url: 'https://github.com/JustFly1984/react-google-maps-api/pull/3266',
      description: pt
        ? 'Corrigi um loop infinito de re-renderização no exemplo da Directions API, que custou ao site de docs mais de 61 mil chamadas indesejadas à API do Google Maps. Reproduzi em um StackBlitz mínimo e entreguei a correção com options memoizado, revisada e mergeada pelo mantenedor.'
        : 'Fixed an infinite re-render loop in the Directions API example, which cost the docs site 61K+ unwanted Google Maps API calls. Reproduced it on a minimal StackBlitz and shipped the memoized-options fix, reviewed and merged by the maintainer.',
      stats: [
        {
          label: pt ? 'BIBLIOTECA' : 'LIBRARY',
          value: pt ? '~2,3M DOWNLOADS SEMANAIS NPM' : '~2.3M WEEKLY NPM DOWNLOADS',
        },
        {
          label: pt ? 'CAUSA' : 'CAUSE',
          value: pt
            ? 'OBJETO DE OPTIONS RECRIADO A CADA RENDER'
            : 'OPTIONS OBJECT RECREATED EVERY RENDER',
        },
        { label: 'STATUS', value: pt ? 'MERGEADA' : 'MERGED' },
      ],
    },
    {
      name: 'ERIKUNHA.DEV',
      company: 'Erikunha',
      kind: 'oss',
      url: 'https://github.com/erikunha/portfolio',
      description: pt
        ? `O endpoint Anthropic em produção deste site (Haiku 5.5, Vercel AI SDK) só migrou para um modelo mais novo depois de passar na avaliação do CI: ${askEvalFigures(SITE_LOCALE.pt, MIGRATION_CI_EVAL_RUN)}, com o juiz LLM checado em 39 casos rotulados por humano. Guardrails: gate de prompt injection, detector de vazamento em streaming, orçamento de gasto no Redis que falha fechado e kill switch. Um servidor MCP expõe o endpoint.`
        : `The live Anthropic endpoint of this site (Haiku 5.5, Vercel AI SDK) moved to a newer model only after its CI eval passed: ${askEvalFigures(SITE_LOCALE.en, MIGRATION_CI_EVAL_RUN)}, with the LLM judge checked on 39 human-labelled cases. Guardrails: a prompt-injection gate, a streaming leak detector, a Redis spend budget that fails closed and a kill switch. An MCP server exposes it.`,
      stats: [
        {
          label: pt ? 'JUIZ LLM' : 'LLM JUDGE',
          value: pt ? 'CONCORDÂNCIA >= 0,85' : 'AGREEMENT >= 0.85',
        },
        { label: pt ? 'GATE JAILBREAK' : 'JAILBREAK GATE', value: pt ? '1,0' : '1.0' },
        {
          label: pt ? 'CUSTO / RESPOSTA' : 'COST / ANSWER',
          value: askCostStat(locale),
        },
      ],
    },
  ];
};

const modelProjects = (pt: boolean): z.input<typeof ProjectSchema>[] => [
  {
    name: 'VISIONLENS',
    company: 'Erikunha',
    kind: 'oss',
    url: 'https://github.com/erikunha/VisionLens',
    description: pt
      ? 'CLI open-source em TypeScript (MIT) que classifica imagens entre sete provedores de visão por LLM, com uma confiança auditável em cada resposta. Passa do modelo local para a nuvem abaixo de 0,70 ou com rótulo desconhecido, resolve o consenso de dois provedores pela confiança e alimenta uma fila de aprendizado ativo.'
      : 'Open-source TypeScript CLI (MIT) that classifies images across seven LLM vision providers, with an auditable confidence on every answer. It escalates from local to cloud below 0.70 or on an unknown label, resolves two-provider consensus by confidence and feeds an active-learning queue.',
    stats: [
      { label: pt ? 'PROVEDORES' : 'PROVIDERS', value: '7' },
      { label: 'CI', value: pt ? '8 WORKFLOWS DE CI' : '8 CI WORKFLOWS' },
      { label: 'GATE', value: pt ? '2 PTS DE MACRO F1' : '2-PT MACRO-F1' },
    ],
  },
  {
    name: 'LEDGERLENS',
    company: 'Erikunha',
    kind: 'oss',
    url: 'https://github.com/erikunha/ledgerlens',
    description: pt
      ? 'Agente open-source (MIT) que investiga reclamações de pagamento e confere cada afirmação contra a evidência citada antes de responder, com escalonamento para revisão humana por regra. Usa seis ferramentas, incluindo text-to-SQL somente leitura e busca de políticas em FAISS. A trajetória de ferramentas ficou abaixo da meta: 0,73 contra 0,80, e trinta casos mostram uma tendência, não significância.'
      : 'Open-source agent (MIT) that investigates payment complaints and checks every claim against its cited evidence before answering, escalating to human review by rule. It uses six tools, including read-only text-to-SQL and FAISS policy search. Tool trajectory missed: 0.73 against a 0.80 target, and thirty cases show a trend, not significance.',
    stats: [
      {
        label: pt ? 'CORREÇÃO' : 'CORRECTNESS',
        value: pt ? '0,82 CONTRA 0,55 REACT' : '0.82 VS 0.55 REACT',
      },
      { label: pt ? 'REVISÃO HUMANA' : 'HUMAN REVIEW', value: pt ? '9,3 DE 30' : '9.3 OF 30' },
      { label: 'STACK', value: 'PYTHON / LANGCHAIN' },
    ],
  },
];

const learningProjects = (pt: boolean): z.input<typeof ProjectSchema>[] => [
  {
    name: 'VAULT_OF_LOCI',
    company: 'Erikunha',
    kind: 'oss',
    url: 'https://github.com/erikunha/vault-of-loci',
    description: pt
      ? 'Agentes de IA costumam responder, não ensinar. Este template de vault do Obsidian open-source (MIT, Python) inverte isso: a tentativa vem antes da dica e a revelação espera a nota de confiança. Um teste avaliado por um modelo de outra família segura as regras de tutor, e um ledger mede retenção em 7, 30 e 90 dias.'
      : 'AI agents tend to answer instead of teach. This open-source Obsidian vault template (MIT, Python) reverses that: the attempt comes before the hint and the reveal waits for a confidence rating. A test graded by a model of another family holds the tutor rules, and a ledger measures retention at 7, 30 and 90 days.',
    stats: [
      { label: pt ? 'CENÁRIOS' : 'SCENARIOS', value: '17' },
      { label: pt ? 'BARRA' : 'PASS BAR', value: '28/34' },
      {
        label: pt ? 'FERRAMENTAS' : 'AGENT TOOLS',
        value: pt ? '7 · UM AGENTS.MD' : '7 · ONE AGENTS.MD',
      },
    ],
  },
];

const projectsFor = (locale: SiteLocale): Project[] => {
  const pt = locale === SITE_LOCALE.pt;
  return z
    .array(ProjectSchema)
    .length(PROJECT_COUNT)
    .parse([...shippedProjects(locale), ...modelProjects(pt), ...learningProjects(pt)]);
};

export const projects: Record<SiteLocale, Project[]> = {
  [SITE_LOCALE.en]: projectsFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: projectsFor(SITE_LOCALE.pt),
};
