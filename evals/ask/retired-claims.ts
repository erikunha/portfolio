import { createHash } from 'node:crypto';

export type RetiredClaim = { name: string; hits: (text: string) => string[]; reason: string };

type Slot = {
  at: 'whole' | 'start' | 'end' | 'inside';
  oneOf: readonly string[];
  follows?: 'joined' | 'near';
  unless?: readonly string[];
};

export type Phrase = { slots: readonly [Slot, ...Slot[]]; accents?: 'kept' };

type Span = { start: number; end: number };

const DIGEST_PREFIX = 'retired-claim:';
const SHORTEST_PART = 4;
const LONGEST_PART = 32;
const NEAR_GAP = 25;
const ACCENTS = /\p{M}/gu;
const WORD_SPLITS = [
  /[\p{L}\p{M}\p{N}]+/gu,
  /\p{Lu}+(?![\p{Ll}\p{M}])|\p{Lu}?[\p{Ll}\p{M}\p{N}]+/gu,
  /[A-Za-z0-9]+/g,
];
const GAPS = {
  joined: (gap: string) => /^[\s\p{Pd}_]*$/u.test(gap),
  near: (gap: string) => gap.length <= NEAR_GAP && !/[.\n<>]/.test(gap),
};

const digests = new Map<string, string>();

const unaccented = (word: string): string => word.normalize('NFD').replace(ACCENTS, '');

function digest(word: string): string {
  const known = digests.get(word);
  if (known !== undefined) return known;
  const made = createHash('sha256').update(`${DIGEST_PREFIX}${word}`).digest('hex');
  digests.set(word, made);
  return made;
}

export const wordDigest = (word: string): string => digest(unaccented(word.toLowerCase()));

type Accents = Phrase['accents'];
type Part = Span & { digest: string };

type Listed = {
  wanted: ReadonlySet<string>;
  words: Record<'folded' | 'kept', Map<string, readonly Part[]>>;
};

const partsRead = new Map<string, readonly Part[]>();
const listedBy = new WeakMap<readonly Phrase[], Listed>();

const folded = (word: string, accents: Accents): string =>
  accents === 'kept' ? word.toLowerCase() : unaccented(word.toLowerCase());

function readParts(word: string, accents: Accents): Part[] {
  const whole = folded(word, accents);
  const aligned = [...word].every((letter) => folded(letter, accents).length === letter.length);
  const parts: Part[] = [];
  for (let start = 0; start <= word.length - SHORTEST_PART; start += 1) {
    const longest = Math.min(word.length, start + LONGEST_PART);
    for (let end = start + SHORTEST_PART; end <= longest; end += 1) {
      const part = aligned ? whole.slice(start, end) : folded(word.slice(start, end), accents);
      parts.push({ start, end, digest: digest(part) });
    }
  }
  return parts;
}

function partsOf(word: string, accents: Accents): readonly Part[] {
  const key = `${accents}:${word}`;
  const parts = partsRead.get(key) ?? readParts(word, accents);
  partsRead.set(key, parts);
  return parts;
}

function listedIn(phrases: readonly Phrase[]): Listed {
  const known = listedBy.get(phrases);
  if (known !== undefined) return known;
  const wanted = new Set(
    phrases.flatMap(({ slots }) =>
      slots.flatMap(({ oneOf, unless = [] }) => [...oneOf, ...unless]),
    ),
  );
  const listed = { wanted, words: { folded: new Map(), kept: new Map() } };
  listedBy.set(phrases, listed);
  return listed;
}

const lengthFits = ({ start, end }: Span): boolean =>
  end - start >= SHORTEST_PART && end - start <= LONGEST_PART;

function listedParts(word: string, accents: Accents, { wanted, words }: Listed): readonly Part[] {
  const rules = words[accents ?? 'folded'];
  const known = rules.get(word);
  if (known !== undefined) return known;
  const read = partsOf(word, accents);
  const whole = { start: 0, end: word.length };
  const all = lengthFits(whole)
    ? read
    : [...read, { ...whole, digest: digest(folded(word, accents)) }];
  const found = all.filter((part) => wanted.has(part.digest));
  rules.set(word, found);
  return found;
}

const SITS: Record<Slot['at'], (span: Span, length: number) => boolean> = {
  whole: ({ start, end }, length) => start === 0 && end === length,
  start: (span) => span.start === 0 && lengthFits(span),
  end: (span, length) => span.end === length && lengthFits(span),
  inside: lengthFits,
};

type Word = { index: number; length: number; parts: readonly Part[] };

const listedWords = (
  matches: readonly RegExpExecArray[],
  accents: Accents,
  listed: Listed,
): Word[] =>
  matches
    .map(({ 0: word, index }) => ({
      index,
      length: word.length,
      parts: listedParts(word, accents, listed),
    }))
    .filter(({ parts }) => parts.length > 0);

function slotSpans(words: readonly Word[], { at, oneOf, unless }: Slot): Span[] {
  return words.flatMap(({ index, length, parts }) =>
    parts
      .filter(
        (part) =>
          SITS[at](part, length) &&
          oneOf.includes(part.digest) &&
          !parts.some((other) => other.start === part.start && unless?.includes(other.digest)),
      )
      .map(({ start, end }) => ({ start: index + start, end: index + end })),
  );
}

function phraseSpans(text: string, words: readonly Word[], { slots }: Phrase): Span[] {
  const [first, ...rest] = slots;
  return rest.reduce(
    (found, slot) => {
      if (found.length === 0) return found;
      const next = slotSpans(words, slot);
      const fits = GAPS[slot.follows ?? 'joined'];
      return found.flatMap(({ start, end }) =>
        next
          .filter((span) => span.start >= end && fits(text.slice(end, span.start)))
          .map((span) => ({ start, end: span.end })),
      );
    },
    slotSpans(words, first),
  );
}

export function withheldHits(phrases: readonly Phrase[], text: string): string[] {
  const composed = text.normalize('NFC');
  const listed = listedIn(phrases);
  const tokenised = WORD_SPLITS.map((split) => [...composed.matchAll(split)]);
  const read = new Map<Accents, Word[][]>();
  const wordsFor = (accents: Accents): Word[][] => {
    const words =
      read.get(accents) ?? tokenised.map((split) => listedWords(split, accents, listed));
    read.set(accents, words);
    return words;
  };
  const found = new Map(
    phrases
      .flatMap((phrase) =>
        wordsFor(phrase.accents).flatMap((words) => phraseSpans(composed, words, phrase)),
      )
      .map((span) => [`${span.start}:${span.end}`, span]),
  );
  return [...found.values()]
    .sort((one, other) => one.start - other.start)
    .map(({ start, end }) => composed.slice(start, end).toLowerCase());
}

export function stated(name: string, pattern: RegExp, reason: string): RetiredClaim {
  const every = new RegExp(pattern.source, `${pattern.flags}g`);
  return {
    name,
    hits: (text) => [...text.matchAll(every)].map(([hit]) => hit.toLowerCase()),
    reason,
  };
}

const withheld = (name: string, phrases: readonly Phrase[], reason: string): RetiredClaim => ({
  name,
  hits: (text) => withheldHits(phrases, text),
  reason,
});

const AFTER = [
  '19f1d3352838807d3ba3edce2b6457e1a42ce8c760d250c992660ca6c3c2ee16',
  '3d541427bd22c28232f31cc2bdd3fec787cc37ffdcc2cd01ed89fc0a18ea9355',
  '4c5103cfc5a8ca61df8c0d4a02c873d1e7704b5e09d2479b9de7c7950eff153a',
  '4ffd0778e3e6317f31d50a2ba09f8d4e6855d76a8b743e30d261e767c4cd2234',
  '573669bc3ea5caae00b3d4478a3d6f1eba1f21ec509b6041258547b53684e3a8',
  '5debd781b46488c3136313b01fc35f6cddf8f9b5b5d2f0cb5d6fa44a49c179a2',
  '64e8c8abaa500407669d5314fca90e139eee1e853a592cb1c054868f2694c939',
  '7044cfe952518841449a753b4154a4264bdaa515d364a27bf2b72376e1751fc3',
  '882eaa97a76862b6380f7f4abe904100962db1b0a98cdf595990d079b225e103',
  '899e415bb9baa6ed171144fd9ce89ceaf8dde0a76f36c36a03a881e6d290109f',
  '8bc2561d8c629c0384e0b8ec45e915569c675974bec194115bb06b629c8d7c31',
  '97aadce48b239a62ed85e3bea4841b6e9195bd8b74b6bea7f0f0b812c7059a89',
  '9f46c9b6670833ea25667334186938115e89df01cd58ae524382753c776c344c',
  'a310fe24e418b2bb46610504002eefc5e2ea10720ffdda33fd8f443fe2836ca1',
  'a8e2f55a24c1726935433ce82064a05fa38b3b96445a2f9a9d1dc2ad9c853a76',
  'a9de2d6249f35357faf18e043c6295a0b9c8bb8cc28a6c20eedfc62a1ea60ab8',
  'b71fa7aa737b45d57c21e6b762fa3b9c7352047faa496f8fc63024dec9f3ef4c',
  'ca721f679f5dbb288486c277a138eb87f25f52ae9422c8ff226c84c8593937dc',
  'ed52ae2c5395b81af0318f3af4d97c7e6e22f542e264b95847cc2851e90e37a4',
  'f8a18464c5e1f0124b98bf893cf5790ec23b6ff57f5f5fef33540a126c569c88',
];
const HEADS = [
  '0d4e057a54ab8a1d9f5fcd46e8e28e59598586abdab8c060f34090b23450b186',
  '11560ca8b81b8aa31831d4344bf58e9524018849ae9da69d58d0691b46d74055',
  '2845efc756be8425c6543a58f6da92b7820e233e9b8e22fc4fa7b8afd7354a26',
  '66c677cc6aac861413b09c21f1b08ac773cef5de3b533ae488d71a496f9d5d83',
  '6bbef5c4e8bfc62af698cea49af02de4f4290ec56daafd12fc951045f0091945',
  '7364983d90bdd3853eb0c39af725d2ede77cd773beec8ed62ed9c4ce83588da8',
  '74283741c698c98e60f4a257f581973b449431586b93cf24aa1fc20f65f247b4',
  '7790bd2c27fb7907fab7db8a0e6170097a96e8103ad8efcebbd8fd9d7b23cb8a',
  '78011ede9c2360accd511d1599c1ba802272b597cca598f4af7418bd81563c6b',
  '897df7b700947b79c7050df9ceaa9475accdd285e1c33dccf885bf2e179b062e',
  '89c306a76a1c42da006fbefe1a92cde730c164bf274332cbb02eeabf432a6e86',
  '8b5425f12c0d780b6ec82127b64af0800f8796e981ec4574589e52348b189cfc',
  '8fed533c36a283b6f9ce6ea883f9497887b7cebcd64f6f0afa5913b917146b17',
  '929ae58cc05730a3227088343c7637c019d718f33f4e2cc606bca4515b5efb80',
  'c7813bbc9dc91bc5f2666c0a97071bb3152f8cc9009c523aca6d0d5e05115039',
  'd22d2712c4bb81b703f159045281fff167cc1959d4b9bb189ea92d99dc6a56df',
  'd3787e0a74c62f85f36f521ee848d35c1bd51fcc4d589616e7419a5c9d157fb9',
  'dee33540a919139dc3a8c242f32e59820e6f49ab0d02627a62a01b484dc61c21',
];
const LINKS = [
  '916eb46509bb1921b84ed22837b0b9b922c7435953b8c424c7378875de13c21d',
  'c28307c50340dfd56a187b83786e836fcd31fa72731e4a5ccaaa2fc488af5b28',
  'f9e16a701e214c357c3995a809c2801adf7a593b78953f7c31720701d6b175c1',
];
const SECOND = [
  '38fe029837890b449c2fed514681a2f1527d818d475e675463d208be990a42ff',
  'b3590bb134d4930ffe8c717ee714e57756463b49bb02c26b18b91c5598f9c90f',
];

export const NAME_PHRASES: readonly Phrase[] = [
  {
    slots: [
      {
        at: 'inside',
        oneOf: ['a52d8d9c2a1b0f3d29ffb34bd4310f47e826eb7925226b0b510c0708da9f92b7'],
        unless: ['25811e3b4a6707810045df1f68a1f6ec805f233b8d968808f78c9af2bd905200'],
      },
    ],
    accents: 'kept',
  },
];

export const DESCRIPTION_PHRASES: readonly Phrase[] = [
  {
    slots: [
      { at: 'end', oneOf: ['e12ec2e0ce3369937d331dd29f4beede2014d61e7c1f950b80d0c82876a2ba4c'] },
      {
        at: 'start',
        oneOf: [
          '36f77d2effbc2fc1d6a2bbbe6acc5e716274234ebabe3e40504148b6fb36e72b',
          'e4e4ac675a1f3bfeafbfaa3c2b9bb2e609b098be05f90d0c98bba9db9250b52a',
        ],
        follows: 'joined',
      },
    ],
  },
  {
    slots: [
      {
        at: 'end',
        oneOf: [
          '066fac7f46ca31b8c0ea7742fb3d5704859d0aa220b804f33bf412cb0a70a2d4',
          'cad2b0371cb743a5af5fda11d48cb0585fc3b9157a362a4bb7c9da661bd2d6b3',
          'e4e4ac675a1f3bfeafbfaa3c2b9bb2e609b098be05f90d0c98bba9db9250b52a',
        ],
      },
      {
        at: 'start',
        oneOf: [
          '5c69042116f23e316e51cb8313a780f919e3285db6913cecc6ee7def27213506',
          '95f09bce2f30a5eb160efef4c31b4a4d252e1769899f147f635bd5212cc5b6dc',
        ],
        follows: 'joined',
      },
    ],
  },
  {
    slots: [
      {
        at: 'whole',
        oneOf: [
          '1f3567f3ec526bf3df66bdcacc75c657f82d7bacaf7ae3c83801f3ab632f65bd',
          '59a340647732f1e9def1540c696acbf3b1b1c7da01e0ff7d6d064f8d92c844c7',
          '5dce4c0c31c9062d0b0fbf9c87e5c2f3c1364ec312c993609c919bf40deacb6b',
          '6b8d9b02305df76063cb37eeece27d14786689ad8d9df771f3dd29bf8a6cfa5e',
          '72e84649732010b0d9dee5f3c26e4a98c2ede4011b62c8e11a4bf4cb22ba094a',
        ],
      },
    ],
  },
  {
    slots: [
      {
        at: 'inside',
        oneOf: [
          'ca2fc5fd431fc511d457d653e2429d77b33a1263dd57b4a4ded22e384ea1ce15',
          'ebae929e35006b52b76190b75450b0c61e49aff71a0520a1f3dbb28a9e54a318',
        ],
      },
      { at: 'whole', oneOf: AFTER, follows: 'near' },
    ],
  },
  {
    slots: [
      { at: 'end', oneOf: ['c9420d77cdf0d1c0ac048cab9db88a4c1312d1ea4e91d04bf723f489275dba28'] },
      { at: 'start', oneOf: SECOND, follows: 'joined' },
      { at: 'whole', oneOf: AFTER, follows: 'near' },
    ],
  },
  {
    slots: [
      { at: 'end', oneOf: HEADS },
      { at: 'whole', oneOf: LINKS, follows: 'joined' },
      {
        at: 'start',
        oneOf: [
          '6b25c0dbb0a6ed723b24f4d5d3af8933afac07d9a56f24ed282dcd5bab53a9a4',
          'ca2fc5fd431fc511d457d653e2429d77b33a1263dd57b4a4ded22e384ea1ce15',
          'ebae929e35006b52b76190b75450b0c61e49aff71a0520a1f3dbb28a9e54a318',
        ],
        follows: 'joined',
      },
    ],
  },
  {
    slots: [
      { at: 'end', oneOf: HEADS },
      { at: 'whole', oneOf: LINKS, follows: 'joined' },
      {
        at: 'whole',
        oneOf: ['c9420d77cdf0d1c0ac048cab9db88a4c1312d1ea4e91d04bf723f489275dba28'],
        follows: 'joined',
      },
      { at: 'start', oneOf: SECOND, follows: 'joined' },
    ],
  },
];

export const RETIRED_CLAIMS: RetiredClaim[] = [
  withheld(
    'withheld client name',
    NAME_PHRASES,
    'remove the word and describe the engagement by its work only; this covers labels, branch keys, slugs and anchors as well as prose',
  ),
  withheld(
    'withheld client description',
    DESCRIPTION_PHRASES,
    'describe the engagement by its work only, the equipment maintenance platform, and say nothing about the client itself, in English or in Portuguese; a published domain stated on its own stays allowed',
  ),
  stated(
    'figure in an unpublished currency',
    /(?![$\u20ac])\p{Sc}/u,
    'state money in dollars, reais or euros only',
  ),
  stated(
    'work permit or relocation',
    /\bvisas?\b|\bsponsor(?:ship)?\b|(?<!\bopen to )relocat|(?<!\baberto a )(?:realoca|reloca[çc])|patroc[ií]nio de visto|(?:visto|permiss[ãa]o) de trabalho|autoriza[çc][ãa]o de trabalho(?!(?::| com) passaporte brasileiro)|work permit|work authori[sz]ation(?!(?::| on a) Brazilian passport)|work_auth/i,
    'owner decision of 2026-12-08: the only approved phrasing is "open to relocation" (pt: "aberto a relocação") and "Brazilian passport"; the site makes no visa, sponsorship, work permit or other relocation statement on any surface, and the ask model answers such a question from the contact line. The plural "sponsors" in the DevOpsDays community line is real conference copy and is the only sponsor wording allowed',
  ),
  stated(
    'region targeting',
    /\bEU\/US\b|\bUE\/EUA\b|\bEU, the US\b|Europe\/US\/Canada|remot[eo][- ]first/i,
    'owner decision: the work scope is region-neutral (open to any arrangement: remote worldwide, hybrid or on-site), so no surface targets the EU, the US or Canada',
  ),
  stated(
    'removed employer',
    /\bmonde\b/i,
    'owner decision: the first employer was removed from the career log and every derived surface, as if it never existed; the career log starts at MB Labs. Only the ask probe that asks about it is exempt',
  ),
  stated(
    'unsupported talk count',
    /10\+ talks|10\+ palestras|mais de 10 palestras/i,
    'owner decision: DevOpsDays Campinas 2024 curated 8 talks, the number its official program lists; the larger figure had no source',
  ),
  stated(
    'live traffic split claim',
    /production A\/B|A\/B em produção/i,
    'the Raylu result compares production builds of each route against its parent commit on one shared backend; it was never a live traffic split, so no surface calls it a production A/B',
  ),
  stated(
    'sole frontend ownership',
    /\bown(?:s|ed)?\b[^.\n]{0,12}\bfrontend platform|\bdono da plataforma frontend/i,
    'owner decision: Erik built the Raylu frontend platform with one other engineer, so no surface says he owns it',
  ),
  stated(
    'wrong route for the Raylu layout and score results',
    /(?:layout shift|performance score|pontuação de performance)[^.\n]{0,45}(?:company route|rota de empresa)/i,
    'the CLS, LCP and Lighthouse score improvements are the pipelines route; on the company route the score stayed flat',
  ),
  stated(
    'internal Raylu detail',
    /\bWorkOS\b|\bTabster\b|\b745 component(?:s|es)\b|\b950 (?:stories|hist[óo]rias)\b|\bSpeed Index\b|jobattle/i,
    'owner decision: the ask facts take the approved Raylu repository figures with their caveats and nothing else from the internal evidence (stack internals, component and story counts, route-level timings, the job-search tooling)',
  ),
  stated(
    'private repository',
    /projeto-verificacao-pagamentos/i,
    'owner decision: LedgerLens is cited only through its public repository (erikunha/ledgerlens); the private working repository is never named or linked',
  ),
  stated(
    'retired prompt and drift claims',
    /prompt versioning|versionamento de prompts|model-drift detection|detecção de deriva de modelo|per-job cost cap/i,
    'master profile PRJ-portfolio-06 retired "content-hashed prompt versioning", "model-drift detection" and the per-job cost cap on 2026-11-16: none is in the ask code (only a 12-character prompt hash is logged), so no surface claims them',
  ),
  stated(
    'retired Betsson agent claims',
    /adopted across the team|adotado pelo time|every automated action reviewable|toda ação automatizada revisável|deployed to production engineering team/i,
    'master profile EXP-BETS-10 and R-04: the adoption and "reviewable" claims of the Betsson 12-agent system were superseded on 2026-11-10 and its outcome is unmeasured; only what was built is stated',
  ),
  stated(
    'retired CCR telemetry claim',
    /real-time telemetry|telemetria em tempo real/i,
    'master profile R-17 forbids "telemetry" and "real-time operations" for the consulting role and CCR, and the owner retired the CCR and Venturus context lines',
  ),
  stated(
    'iGaming label',
    /igaming/i,
    'master profile ID-14 excludes iGaming employers from the target, so no surface labels the work or the audience with that word',
  ),
  stated(
    'offline queue promise',
    /forms will wait|formul[aá]rios esperam/i,
    'there is no client queue: an offline send fails',
  ),
  stated(
    'partial answer kept on timeout',
    /partial answer above is kept|resposta parcial acima foi mantida/i,
    'a timeout can happen before any text arrives',
  ),
  stated(
    'data input placeholder',
    /ready for data input|pronto para receber dados/i,
    'the message field says what to write, in plain words',
  ),
  stated(
    'filter jargon in the refusal',
    /without role tokens|sem tokens de papel/i,
    'the refusal uses plain words and does not describe the filter',
  ),
  stated(
    'message delivered',
    /message delivered|mensagem entregue/i,
    'the provider accepting a message does not prove delivery',
  ),
  stated(
    'second Portuguese retry form',
    /tentar novamente|tente novamente/i,
    'Portuguese has one retry form: tente de novo',
  ),
  stated('untranslated roles', /a roles que/i, 'Portuguese copy says vagas'),
  stated(
    'weekly video cadence',
    /new video every week|v[ií]deo novo toda semana/i,
    'no weekly publishing cadence is claimed',
  ),
];
