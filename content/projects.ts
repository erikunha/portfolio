import { z } from 'zod';
import { askCostStat } from './ask-eval-runs';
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
        ? 'Corrigi um loop infinito de re-renderização no exemplo da Directions API, que custava ao site de docs mais de 61 mil chamadas indesejadas à API do Google Maps. Reproduzi em um StackBlitz mínimo e entreguei uma correção com callback estável, revisada pelo mantenedor.'
        : 'Fixed an infinite re-render loop in the Directions API example, which cost the docs site 61K+ unwanted Google Maps API calls. Reproduced it on a minimal StackBlitz and shipped a stable-callback fix the maintainer reviewed.',
      stats: [
        {
          label: pt ? 'BIBLIOTECA' : 'LIBRARY',
          value: pt ? '~2,3M DOWNLOADS SEMANAIS NPM' : '~2.3M WEEKLY NPM DOWNLOADS',
        },
        {
          label: pt ? 'CAUSA' : 'CAUSE',
          value: pt
            ? 'NOVA IDENTIDADE DE CALLBACK A CADA RENDER'
            : 'NEW CALLBACK IDENTITY EVERY RENDER',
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
        ? 'Uma troca de modelo só vai ao ar se o CI passar um eval contra o modelo vivo, com correção travada em 0,9 e o juiz LLM checado em 39 casos rotulados por humano. O endpoint Anthropic em produção deste portfólio (Haiku 5.5, Vercel AI SDK) migrou depois de passar, com gate de prompt injection, detector de vazamento em streaming, orçamento de gasto no Redis que falha fechado e kill switch; um servidor MCP expõe o endpoint.'
        : 'A model change ships only if CI passes an eval against the live model, with correctness gated at 0.9 and the LLM judge checked on 39 human-labelled cases. The production Anthropic endpoint of this portfolio (Haiku 5.5, Vercel AI SDK) moved over after it passed, with a prompt-injection gate, a streaming leak detector, a Redis spend budget that fails closed and a kill switch; an MCP server exposes it.',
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
      ? 'Saída probabilística de visão é difícil de auditar, então este CLI open-source em TypeScript (MIT) classifica imagens com uma confiança auto-obtida em cada resposta. Escala de local para nuvem abaixo de 0,70 ou com rótulo desconhecido, resolve o consenso de dois provedores pela confiança e alimenta uma fila de aprendizado ativo.'
      : 'Probabilistic vision output is hard to audit, so this open-source TypeScript CLI (MIT) classifies images with a self-elicited confidence on every answer. It escalates from local to cloud below 0.70 or on an unknown label, resolves two-provider consensus by confidence and feeds an active-learning queue.',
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
      ? 'Um agente open-source (MIT) que investiga reclamações de pagamento com seis ferramentas, incluindo text-to-SQL somente leitura atrás de um guard e busca em políticas via FAISS; um verificador confere cada afirmação contra a evidência citada e escala para revisão humana por regra. A trajetória de ferramentas ficou abaixo da meta: 0,73 contra 0,80, e trinta casos mostram uma tendência, não significância.'
      : 'An open-source agent (MIT) that investigates payment complaints with six tools, including read-only text-to-SQL behind a guard and FAISS policy search; a verifier checks every claim against its cited evidence and escalates to human review by rule. Tool trajectory missed: 0.73 against a 0.80 target, and thirty cases show a trend, not significance.',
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
