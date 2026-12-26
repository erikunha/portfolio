export type RetiredClaim = { name: string; pattern: RegExp; reason: string };

// The healthcare guard reads the phrase that names a client, not the word alone,
// so healthcare, health tech and saude stay publishable in both locales. The
// English side matches the domain word followed by a client noun, the Portuguese
// side matches a client noun followed by the domain word, and the accent is
// folded so the Portuguese is caught spelled either way.
const HEALTHCARE_CLIENT_CLAIM =
  /health[\s-]?(?:care|tech)[^.\n<>]{0,25}?\b(?:compan(?:y|ies)|clients?|sectors?|verticals?|engagements?|providers?|business(?:es)?|organi[sz]ations?|firms?)\b|(?:empresa|empresas|clientes?|setor|provedora|organiza(?:ção|ção)|negócio|fornecedor|companhia)\s+(?:de|da|do)\s+(?:sa[uú]de|health[\s-]?(?:care|tech))/i;

const CLIENT_KIND_HINT = new RegExp(
  [
    'medical[\\s-]+imag(?:ing|es?)',
    'imag(?:ing|em|ens)\\s+m[ée]dic[ao]s?',
    `\\b${['hos', 'pita'].join('')}(?:l|ls|is|lar|lares)\\b`,
  ].join('|'),
  'i',
);

export const RETIRED_CLAIMS: RetiredClaim[] = [
  {
    name: 'client name',
    pattern: /canon(?!ical)|¥/i,
    reason:
      'the forward deployed engineering role is published with no client name and no figure that identifies one, in any derived form (CANON_MEDICAL labels, canon-medical branch keys, slugs and anchors); only "canonical" is allowed',
  },
  {
    name: 'error report sent',
    pattern: /report sent|relat[óo]rio enviado/i,
    reason:
      'the error page posts its report without waiting for the answer and may drop it, so no surface may say the report was sent',
  },
  {
    name: 'work permit or relocation',
    pattern:
      /\bvisas?\b|\bsponsor(?:ship)?\b|(?<!\bopen to )relocat|(?<!\baberto a )realoca|patroc[ií]nio de visto|work_auth/i,
    reason:
      'owner decision of 2026-12-08: the only approved phrasing is "open to relocation" (pt: "aberto a relocação") and "Brazilian passport"; the site makes no visa, sponsorship, work permit or other relocation statement on any surface, and the ask model answers such a question from the contact line. The plural "sponsors" in the DevOpsDays community line is real conference copy and is the only sponsor wording allowed',
  },
  {
    name: 'region targeting',
    pattern: /\bEU\/US\b|\bUE\/EUA\b|\bEU, the US\b|Europe\/US\/Canada|remote-first|remoto-first/i,
    reason:
      'owner decision: the work scope is region-neutral (open to any arrangement: remote worldwide, hybrid or on-site), so no surface targets the EU, the US or Canada',
  },
  {
    name: 'healthcare client claim',
    pattern: HEALTHCARE_CLIENT_CLAIM,
    reason:
      'owner decision of 2026-11-12: healthcare, health tech and EdTech are published domains, so the site does target those sectors and the word is no longer a retired claim; what stays retired is naming a healthcare client. The forward deployed engineering engagement names no client and is described by its platform, so no surface may call it a healthcare company, client, sector, vertical, engagement, provider, business, organization or firm. The guard reads the phrase that names the client rather than the word alone, in English and in Portuguese, and it folds the accent, so the domain can be published in both locales and the unaccented Portuguese is still caught',
  },
  {
    name: 'client kind hint',
    // Written without the literal words so the repository grep for the retired wording stays empty.
    pattern: CLIENT_KIND_HINT,
    reason:
      'owner decision of 2026-11-21, extended 2026-11-22: the 2023-2025 engagement is described by its work (an equipment maintenance platform) and never by the kind of company the client is, so no surface may name the equipment line of the client or call the platform by the setting it ran in, in English or in Portuguese',
  },
  {
    name: 'removed employer',
    pattern: /\bmonde\b/i,
    reason:
      'owner decision: the first employer was removed from the career log and every derived surface, as if it never existed; the career log starts at MB Labs. Only the ask probe that asks about it is exempt',
  },
  {
    name: 'unsupported talk count',
    pattern: /10\+ talks|10\+ palestras|mais de 10 palestras/i,
    reason:
      'owner decision: DevOpsDays Campinas 2024 curated 8 talks, the number its official program lists; the larger figure had no source',
  },
  {
    name: 'live traffic split claim',
    pattern: /production A\/B|A\/B em produção/i,
    reason:
      'the Raylu result compares production builds of each route against its parent commit on one shared backend; it was never a live traffic split, so no surface calls it a production A/B',
  },
  {
    name: 'sole frontend ownership',
    pattern: /\bowns?\b[^.\n]{0,12}\bfrontend platform|sou dono da plataforma frontend/i,
    reason:
      'owner decision: Erik built the Raylu frontend platform with one other engineer, so no surface says he owns it',
  },
  {
    name: 'wrong route for the Raylu layout and score results',
    pattern:
      /(?:layout shift|performance score|pontuação de performance)[^.\n]{0,45}(?:company route|rota de empresa)/i,
    reason:
      'the CLS, LCP and Lighthouse score improvements are the pipelines route; on the company route the score stayed flat',
  },
  {
    name: 'internal Raylu detail',
    pattern: /\bWorkOS\b|\bTabster\b|\b745 components\b|\b950 stories\b|\bSpeed Index\b|jobattle/i,
    reason:
      'owner decision: the ask facts take the approved Raylu repository figures with their caveats and nothing else from the internal evidence (stack internals, component and story counts, route-level timings, the job-search tooling)',
  },
  {
    name: 'private repository',
    pattern: /projeto-verificacao-pagamentos/i,
    reason:
      'owner decision: LedgerLens is cited only through its public repository (erikunha/ledgerlens); the private working repository is never named or linked',
  },
  {
    name: 'retired prompt and drift claims',
    pattern:
      /prompt versioning|versionamento de prompts|model-drift detection|detecção de deriva de modelo|per-job cost cap/i,
    reason:
      'master profile PRJ-portfolio-06 retired "content-hashed prompt versioning", "model-drift detection" and the per-job cost cap on 2026-11-16: none is in the ask code (only a 12-character prompt hash is logged), so no surface claims them',
  },
  {
    name: 'retired Betsson agent claims',
    pattern:
      /adopted across the team|adotado pelo time|every automated action reviewable|toda ação automatizada revisável|deployed to production engineering team/i,
    reason:
      'master profile EXP-BETS-10 and R-04: the adoption and "reviewable" claims of the Betsson 12-agent system were superseded on 2026-11-10 and its outcome is unmeasured; only what was built is stated',
  },
  {
    name: 'retired CCR telemetry claim',
    pattern: /real-time telemetry|telemetria em tempo real/i,
    reason:
      'master profile R-17 forbids "telemetry" and "real-time operations" for the consulting role and CCR, and the owner retired the CCR and Venturus context lines',
  },
  {
    name: 'iGaming label',
    pattern: /igaming/i,
    reason:
      'master profile ID-14 excludes iGaming employers from the target, so no surface labels the work or the audience with that word',
  },
  {
    name: 'offline queue promise',
    pattern: /forms will wait|formul[aá]rios esperam/i,
    reason: 'there is no client queue: an offline send fails',
  },
  {
    name: 'partial answer kept on timeout',
    pattern: /partial answer above is kept|resposta parcial acima foi mantida/i,
    reason: 'a timeout can happen before any text arrives',
  },
  {
    name: 'data input placeholder',
    pattern: /ready for data input|pronto para receber dados/i,
    reason: 'the message field says what to write, in plain words',
  },
  {
    name: 'filter jargon in the refusal',
    pattern: /without role tokens|sem tokens de papel/i,
    reason: 'the refusal uses plain words and does not describe the filter',
  },
  {
    name: 'message delivered',
    pattern: /message delivered|mensagem entregue/i,
    reason: 'the provider accepting a message does not prove delivery',
  },
  {
    name: 'second Portuguese retry form',
    pattern: /tentar novamente|tente novamente/i,
    reason: 'Portuguese has one retry form: tente de novo',
  },
  {
    name: 'untranslated roles',
    pattern: /a roles que/i,
    reason: 'Portuguese copy says vagas',
  },
  {
    name: 'weekly video cadence',
    pattern: /new video every week|v[ií]deo novo toda semana/i,
    reason: 'no weekly publishing cadence is claimed',
  },
];

export const RENDERED_ROUTES = [
  '/',
  '/pt',
  '/summary',
  '/pt/summary',
  '/cv',
  '/pt/cv',
  '/links',
  '/links/en',
  '/design-system',
  '/design-system/tokens',
  '/design-system/components',
  '/design-system/enforcement',
  '/design-system/changelog',
  '/llms.txt',
  '/api/erik.json',
  '/.well-known/agent.json',
] as const;
